import { build } from "esbuild";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { relative, resolve, isAbsolute } from "node:path";
import { mkdirSync, unlinkSync } from "node:fs";
import type { ParticleEffect, ParticleId, ParticleVariables } from "../../../sdk/particles.mts";
import type { Config } from "../../project/types.mts";
import { compileParticleExpression } from "./typescript.mts";
import { compiledExpression, emitMolang, isCompiledExpression } from "./expression.mts";
import { discoverDeclarations, mergeLegacyDeclarations } from "../declarations.mts";
import { compareVersions } from "../../project/versions.mts";
import { projectSources } from "../source.mts";

const require = createRequire(import.meta.url);
export interface ParticleDocument {
  id: string;
  document: object;
}

/** Materialize the Bedrock representation only when writing a resource pack. */
export function serializeBedrockParticle(definition: ParticleDocument): string {
  const { document } = definition;
  const versioned = "format_version" in document && document.format_version === "1.26.10";
  return JSON.stringify(document, (_key, value) => {
    if (!isCompiledExpression(value)) return value;
    const expression = emitMolang(value.$expression);
    return versioned ? { expression, version: 0 } : expression;
  }, 2);
}

export async function loadParticleDefinitions(c: Config, discovered?: ParticleEffect<ParticleId, ParticleVariables>[]): Promise<ParticleDocument[]> {
  const automatic = discovered ?? (await discoverDeclarations(c)).particles;
  const effects = c.particles === undefined ? automatic : mergeLegacyDeclarations(automatic, await loadLegacyParticles(c));
  const format = c.resolvedMinecraft && compareVersions(c.resolvedMinecraft, "1.26.10") >= 0
    ? "1.26.10" : "1.10.0";
  const identifiers = new Set<string>();
  return effects.map((effect) => {
    if (
      !effect ||
      typeof effect.id !== "string" ||
      !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(effect.id) ||
      effect.id.split(/[/:]/).some((p: string) => !p || p === "..")
    )
      throw Error("Invalid particle identifier");
    if (identifiers.has(effect.id)) throw Error("Duplicate particle identifier: " + effect.id);
    identifiers.add(effect.id);
    try {
      return lowerParticle(effect, format);
    } catch (error) {
      throw Error(
        `Particle ${effect.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });
}

async function loadLegacyParticles(c: Config): Promise<ParticleEffect<ParticleId,ParticleVariables>[]> {
  if (typeof c.particles !== "string" || !c.particles)
    throw Error("Invalid particles registry path");
  const entry = resolve(c.root, c.particles),
    rel = relative(resolve(c.root, "src"), entry);
  if (rel.startsWith("..") || isAbsolute(rel) || !/[.]m?ts$/.test(rel))
    throw Error("particles must be a .mts or .ts file under src/");
  const output = resolve(c.root, ".rimeweave", `particles-${randomUUID()}.cjs`);
  mkdirSync(resolve(c.root, ".rimeweave"), { recursive: true });
  await build({
    entryPoints: [entry],
    outfile: output,
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "silent",
    plugins:[projectSources(c,"compile")],
  });
  let effects: unknown;
  try {
    effects = require(output).default;
  } finally {
    delete require.cache[output];
    unlinkSync(output);
  }
  if (!Array.isArray(effects)) throw Error("Particle registry must export an array as default");
  return effects;
}

export function lowerParticle(
  effect: ParticleEffect<ParticleId, ParticleVariables>,
  format: "1.10.0" | "1.26.10" = "1.10.0",
): ParticleDocument {
  for (const [name, value] of Object.entries(effect.variables)) {
    if (
      !/^[a-z_][a-z0-9_]*$/.test(name) ||
      !Number.isFinite(value) ||
      /^(particle|emitter|rw_capture)_/.test(name)
    )
      throw Error("Invalid external particle variable: " + name);
  }
  const { emitter, particle, texture, material } = effect.definition;
  const { rate, shape } = emitter,
    { appearance, motion, collision, spin } = particle;
  const { uv, color } = appearance;
  const components: Record<string, unknown> = {
    [rate.kind === "instant" ? "minecraft:emitter_rate_instant" : "minecraft:emitter_rate_steady"]:
      rate.kind === "instant"
        ? { num_particles: rate.count }
        : { spawn_rate: rate.perSecond, max_particles: rate.maxParticles },
    "minecraft:emitter_lifetime_once": { active_time: emitter.duration ?? 1 },
    [`minecraft:emitter_shape_${shape?.kind ?? "point"}`]: {
      offset: shape?.offset,
      direction: shape?.direction,
      ...(shape?.kind === "sphere" || shape?.kind === "disc"
        ? { radius: shape.radius, surface_only: shape.surface }
        : shape?.kind === "box"
          ? { half_dimensions: shape.halfDimensions, surface_only: shape.surface }
          : {}),
    },
    "minecraft:particle_lifetime_expression": { max_lifetime: particle.lifetime },
    "minecraft:particle_initial_speed": particle.speed ?? 1,
    "minecraft:particle_motion_dynamic": {
      linear_acceleration: motion?.acceleration,
      linear_drag_coefficient: motion?.drag,
      rotation_acceleration: motion?.angularAcceleration,
      rotation_drag_coefficient: motion?.angularDrag,
    },
    ...(spin ? { "minecraft:particle_initial_spin": { rotation: spin.angle, rotation_rate: spin.speed } } : {}),
    "minecraft:particle_appearance_billboard": {
      size: appearance.size,
      facing_camera_mode: appearance.facing ?? "lookat_xyz",
      uv: uv
        ? {
            texture_width: uv.textureSize[0],
            texture_height: uv.textureSize[1],
            ...(uv.flipbook
              ? {
                  flipbook: {
                    base_UV: uv.origin,
                    size_UV: uv.size,
                    step_UV: uv.flipbook.step,
                    frames_per_second: uv.flipbook.framesPerSecond,
                    max_frame: uv.flipbook.frames,
                    stretch_to_lifetime: uv.flipbook.stretchToLifetime,
                    loop: uv.flipbook.loop,
                  },
                }
              : { uv: uv.origin, uv_size: uv.size }),
          }
        : undefined,
    },
    ...(color ? { "minecraft:particle_appearance_tinting": { color } } : {}),
    ...(appearance.lit ? { "minecraft:particle_appearance_lighting": {} } : {}),
    ...(collision
      ? {
          "minecraft:particle_motion_collision": {
            enabled: collision.enabled,
            collision_radius: collision.radius,
            collision_drag: collision.drag,
            coefficient_of_restitution: collision.restitution,
            expire_on_contact: collision.expireOnContact,
          },
        }
      : {}),
  };
  // Keep a neutral expression tree for each callback. The callback itself is never executed by the compiler.
  function lower(value: unknown): unknown {
    if (typeof value === "function")
      return compiledExpression(compileParticleExpression(value, effect.variables));
    if (Array.isArray(value)) return value.map(lower);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value)
          .filter(([, item]) => item !== undefined)
          .map(([key, item]) => [key, lower(item)]),
      );
    if (typeof value === "number" && !Number.isFinite(value))
      throw Error("Non-finite particle constant");
    return value;
  }
  const document = lower({
    format_version: format,
    particle_effect: {
      description: {
        identifier: effect.id,
        basic_render_parameters: {
          texture,
          material: material === "cutout" ? "particles_alpha"
            : material === "additive" ? "particles_add"
              : material === "translucent" ? "particles_blend" : material ?? "particles_blend",
        },
      },
      components,
    },
  }) as object;
  return { id: effect.id, document };
}
