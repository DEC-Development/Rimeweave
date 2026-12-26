import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import { projectAssets } from "../../project/assets.mts";
import { molang } from "./molang.mts";
import type { ParticleDocument } from "./registry.mts";
import { emitJava, isCompiledExpression } from "./expression.mts";

export interface ParticleAsset {
  id: string;
  namespace: string;
  path: string;
  /** Java constructor expression for the shared client particle plan. */
  plan: string;
  texture: Uint8Array;
  steady: boolean;
  collision: boolean;
}

type JsonObject = Record<string, unknown>;
function record(value: unknown, label: string): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Expected object: " + label);
  return value as JsonObject;
}
function keys(value: JsonObject, allowed: string[], label: string) {
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) throw Error("Unsupported " + label + ": " + key);
}
function expr(value: unknown) {
  return `p->${isCompiledExpression(value) ? emitJava(value.$expression) : molang(value)}`;
}
function vector(value: unknown, length: number) {
  if (!Array.isArray(value) || value.length !== length)
    throw Error("Expected a " + length + "-component particle vector");
  return `new Expr[]{${value.map(expr).join(",")}}`;
}
function finite(value: unknown, label: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
    throw Error("Expected positive number: " + label);
  return value;
}

function color(value: unknown): unknown[] {
  if (typeof value === "string" && /^#[0-9a-fA-F]{8}$/.test(value))
    return [3, 5, 7, 1].map((n) => parseInt(value.slice(n, n + 2), 16) / 255);
  if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value))
    return [...[1, 3, 5].map((n) => parseInt(value.slice(n, n + 2), 16) / 255), 1];
  if (Array.isArray(value) && value.length === 3) return [...value, 1];
  if (Array.isArray(value) && value.length === 4) return value;
  throw Error("Expected a particle RGBA color");
}

function gradient(value: unknown): string {
  if (Array.isArray(value) || typeof value === "string")
    return `new Tint(${vector(color(value), 4)},null,null,null)`;
  const tint = record(value, "color gradient");
  keys(tint, ["interpolant", "gradient"], "color gradient");
  const stops = record(tint.gradient, "gradient stops");
  const entries = Object.entries(stops)
    .map(([key, value]) => ({ time: Number(key), value: color(value) }))
    .sort((a, b) => a.time - b.time);
  if (
    !entries.length ||
    entries.some(
      (entry, i) =>
        !Number.isFinite(entry.time) ||
        entry.time < 0 ||
        entry.time > 1 ||
        (i > 0 && entry.time === entries[i - 1].time),
    )
  )
    throw Error("Invalid color gradient stops");
  return `new Tint(null,${expr(tint.interpolant ?? 0)},new double[]{${entries.map((entry) => `${entry.time}d`).join(",")}},new Expr[][]{${entries.map((entry) => vector(entry.value, 4)).join(",")}})`;
}

/** Read unmodified Snowstorm resources, compiling supported components only for Java. */
export function loadJavaParticles(
  c: Config,
  definitions: ParticleDocument[] = [],
): ParticleAsset[] {
  const root = projectAssets(c)?.root ?? join(c.root, "assets"),
    directory = join(root, "particles");
  const result: ParticleAsset[] = [],
    identifiers = new Set<string>();
  function visit(dir: string) {
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, file.name);
      if (file.isSymbolicLink()) throw Error("Unsupported particle resource link: " + path);
      if (file.isDirectory()) {
        visit(path);
        continue;
      }
      if (!file.isFile() || !file.name.endsWith(".json")) continue;
      try {
        const data = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
        const asset = compileParticle(root, data);
        if (identifiers.has(asset.id)) throw Error("Duplicate particle identifier " + asset.id);
        identifiers.add(asset.id);
        result.push(asset);
      } catch (error) {
        throw Error(`Particle ${path}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  if (existsSync(directory)) visit(directory);
  for (const definition of definitions) {
    try {
      const asset = compileParticle(root, definition.document, definition.loopTicks);
      if (identifiers.has(asset.id)) throw Error("Duplicate particle identifier " + asset.id);
      identifiers.add(asset.id);
      result.push(asset);
    } catch (error) {
      throw Error(
        `Particle ${definition.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return result.sort((a, b) => a.id.localeCompare(b.id));
}

function compileParticle(root: string, data: unknown, loopTicks = 0): ParticleAsset {
  const effect = record(record(data, "document").particle_effect, "particle_effect");
  keys(effect, ["description", "components"], "particle effect field");
  const description = record(effect.description, "description"),
    render = record(description.basic_render_parameters, "basic_render_parameters");
  const id = description.identifier;
  if (
    typeof id !== "string" ||
    !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id) ||
    id.split(/[/:]/).some((x) => x === ".." || !x)
  )
    throw Error("Invalid particle identifier");
  const [namespace, path] = id.split(":");
  const material = render.material;
  if (
    material !== "particles_alpha" &&
    material !== "particles_blend" &&
    material !== "particles_opaque" &&
    material !== "particles_add"
  )
    throw Error("Unsupported material " + String(material));
  const texturePath = render.texture;
  if (
    typeof texturePath !== "string" ||
    !/^textures\/[a-z0-9_./-]+$/.test(texturePath) ||
    texturePath.split("/").includes("..")
  )
    throw Error("Invalid particle texture path");
  const texture = readFileSync(
    join(root, texturePath.endsWith(".png") ? texturePath : texturePath + ".png"),
  );
  if (texture.length < 24 || texture.readUInt32BE(0) !== 0x89504e47)
    throw Error("Particle texture must be PNG");
  const components = record(effect.components, "components");
  const supported = [
    "emitter_rate_instant",
    "emitter_rate_steady",
    "emitter_lifetime_once",
    "emitter_lifetime_expression",
    "emitter_shape_point",
    "emitter_shape_sphere",
    "emitter_shape_disc",
    "emitter_shape_box",
    "particle_lifetime_expression",
    "particle_initial_speed",
    "particle_initial_spin",
    "particle_motion_dynamic",
    "particle_appearance_billboard",
    "particle_appearance_tinting",
    "particle_appearance_lighting",
    "particle_motion_collision",
  ];
  keys(
    components,
    supported.map((name) => "minecraft:" + name),
    "Java particle component",
  );
  function component(name: string, allowed: string[]) {
    const value = components["minecraft:" + name];
    const obj = value === undefined ? {} : record(value, name);
    keys(obj, allowed, name);
    return obj;
  }
  const instant = component("emitter_rate_instant", ["num_particles"]),
    steady = component("emitter_rate_steady", ["spawn_rate", "max_particles"]);
  const isSteady = Object.hasOwn(components, "minecraft:emitter_rate_steady");
  if (isSteady && Object.hasOwn(components, "minecraft:emitter_rate_instant"))
    throw Error("Choose one emitter rate");
  const duration = component("emitter_lifetime_once", ["active_time"]).active_time ?? 1;
  if (Object.hasOwn(components, "minecraft:emitter_lifetime_expression")) {
    const lifetime = component("emitter_lifetime_expression", [
      "activation_expression",
      "expiration_expression",
    ]);
    if (
      isSteady ||
      Object.hasOwn(components, "minecraft:emitter_lifetime_once") ||
      (lifetime.activation_expression ?? 1) !== 1 ||
      (lifetime.expiration_expression ?? 0) !== 0
    )
      throw Error(
        "Java supports emitter_lifetime_expression only for always-active instant effects",
      );
  }
  const shapes = ["point", "sphere", "disc", "box"].filter((name) =>
    Object.hasOwn(components, "minecraft:emitter_shape_" + name),
  );
  if (shapes.length > 1) throw Error("Choose one emitter shape");
  const shape = shapes[0] ?? "point";
  const radial = shape === "sphere" || shape === "disc";
  const geometry = component("emitter_shape_" + shape, [
    "offset",
    "direction",
    ...(shape === "disc" ? ["plane_normal"] : []),
    ...(radial
      ? ["radius", "surface_only"]
      : shape === "box"
        ? ["half_dimensions", "surface_only"]
        : []),
  ]);
  if (shape === "disc" && geometry.plane_normal !== undefined) {
    const normal = geometry.plane_normal;
    const vertical = Array.isArray(normal) && normal.length === 3 &&
      normal[0] === 0 && normal[1] === 1 && normal[2] === 0;
    if (normal !== "y" && !vertical) throw Error("Java disc emitters require a horizontal plane");
  }
  const direction = geometry.direction ?? "outwards";
  if (typeof direction === "string" && !["outwards", "inwards"].includes(direction))
    throw Error("Unsupported emitter direction");
  const dims =
    radial ? [geometry.radius ?? 1, 0, 0] : (geometry.half_dimensions ?? [0, 0, 0]);
  const life = component("particle_lifetime_expression", ["max_lifetime"]).max_lifetime ?? 1;
  const motion = component("particle_motion_dynamic", [
    "linear_acceleration",
    "linear_drag_coefficient",
    "rotation_acceleration",
    "rotation_drag_coefficient",
  ]);
  const spin = component("particle_initial_spin", ["rotation", "rotation_rate"]);
  const collision = component("particle_motion_collision", [
    "collision_radius",
    "collision_drag",
    "coefficient_of_restitution",
    "expire_on_contact",
    "enabled",
  ]);
  const billboard = component("particle_appearance_billboard", [
    "size",
    "facing_camera_mode",
    "uv",
  ]);
  const facing = billboard.facing_camera_mode ?? "lookat_xyz";
  if (!["lookat_xyz", "rotate_xyz", "lookat_y", "rotate_y", "direction_z"].includes(String(facing)))
    throw Error("Unsupported billboard facing: " + String(facing));
  const uv = record(billboard.uv ?? {}, "uv");
  keys(uv, ["texture_width", "texture_height", "uv", "uv_size", "flipbook"], "billboard UV");
  const width = finite(uv.texture_width ?? texture.readUInt32BE(16), "texture_width"),
    height = finite(uv.texture_height ?? texture.readUInt32BE(20), "texture_height");
  const flipbook = uv.flipbook === undefined ? undefined : record(uv.flipbook, "flipbook");
  if (flipbook)
    keys(
      flipbook,
      [
        "base_UV",
        "size_UV",
        "step_UV",
        "frames_per_second",
        "max_frame",
        "stretch_to_lifetime",
        "loop",
      ],
      "flipbook",
    );
  const flipbookPlan = flipbook
    ? `new Flipbook(${vector(flipbook.step_UV ?? [0, 0], 2)},${expr(flipbook.frames_per_second ?? 1)},${expr(flipbook.max_frame ?? 1)},${flipbook.stretch_to_lifetime === true},${flipbook.loop === true})`
    : "null";
  const tint = gradient(component("particle_appearance_tinting", ["color"]).color ?? [1, 1, 1, 1]);
  const initialSpeed = components["minecraft:particle_initial_speed"] ?? 1;
  const plan = `new Plan(${[
    isSteady,
    expr(instant.num_particles ?? 10),
    expr(steady.spawn_rate ?? 10),
    expr(steady.max_particles ?? 50),
    expr(duration),
    loopTicks,
    JSON.stringify(shape),
    vector(dims, 3),
    vector(geometry.offset ?? [0, 0, 0], 3),
    geometry.surface_only === true,
    JSON.stringify(typeof direction === "string" ? direction : "vector"),
    vector(typeof direction === "string" ? [0, 0, 0] : direction, 3),
    expr(life),
    Array.isArray(initialSpeed) ? "null" : expr(initialSpeed),
    Array.isArray(initialSpeed) ? vector(initialSpeed, 3) : "null",
    vector(motion.linear_acceleration ?? [0, 0, 0], 3),
    expr(motion.linear_drag_coefficient ?? 0),
    expr(spin.rotation ?? 0),
    expr(spin.rotation_rate ?? 0),
    expr(motion.rotation_acceleration ?? 0),
    expr(motion.rotation_drag_coefficient ?? 0),
    vector(billboard.size ?? [0.1, 0.1], 2),
    JSON.stringify(facing),
    vector(flipbook?.base_UV ?? uv.uv ?? [0, 0], 2),
    vector(flipbook?.size_UV ?? uv.uv_size ?? [width, height], 2),
    `${width}d`,
    `${height}d`,
    flipbookPlan,
    tint,
    material === "particles_add" ? "Material.ADDITIVE" : material === "particles_blend" ? "Material.TRANSLUCENT" : "Material.OPAQUE",
    Object.hasOwn(components, "minecraft:particle_appearance_lighting"),
    Object.hasOwn(components, "minecraft:particle_motion_collision"),
    expr(collision.enabled ?? 1),
    expr(collision.collision_radius ?? 0.01),
    expr(collision.collision_drag ?? 0),
    expr(collision.coefficient_of_restitution ?? 0),
    collision.expire_on_contact === true,
  ].join(",")})`;
  return { id, namespace, path, plan, texture, steady:isSteady && loopTicks === 0, collision:Object.hasOwn(components,"minecraft:particle_motion_collision") };
}
