import { build } from "esbuild";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { relative, resolve, isAbsolute } from "node:path";
import { existsSync, mkdirSync, unlinkSync } from "node:fs";
import type { EntityBehavior, EntityDefinition } from "../sdk/entity.mts";
import type { Config, Files } from "./types.mts";
const require = createRequire(import.meta.url);
const positive = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0;

/** Evaluate an explicit entity registry at build time, separate from gameplay entry. */
export async function loadEntities(c: Config): Promise<EntityDefinition[]> {
  if (c.entities === undefined) return [];
  if (typeof c.entities !== "string" || !c.entities) throw Error("Invalid entities registry path");
  const entry = resolve(c.root, c.entities);
  const rel = relative(resolve(c.root, "src"), entry);
  if (rel.startsWith("..") || isAbsolute(rel) || !/[.]m?ts$/.test(rel))
    throw Error("entities must be a .mts or .ts file under src/");
  const output = resolve(c.root, ".rimeweave", `entities-${randomUUID()}.cjs`);
  mkdirSync(resolve(c.root, ".rimeweave"), { recursive: true });
  await build({
    entryPoints: [entry],
    outfile: output,
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "silent",
  });
  let definitions: EntityDefinition[];
  try {
    definitions = require(output).default;
  } finally {
    delete require.cache[output];
    unlinkSync(output);
  }
  if (!Array.isArray(definitions)) throw Error("Entity registry must export an array as default");
  const seen = new Set<string>();
  for (const d of definitions) {
    if (!d || typeof d.id !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(d.id))
      throw Error("Invalid entity id");
    if (seen.has(d.id)) throw Error("Duplicate entity id: " + d.id);
    seen.add(d.id);
    if (!positive(d.health) || !d.size || !positive(d.size.width) || !positive(d.size.height))
      throw Error("Invalid health or dimensions for " + d.id);
    if (d.movement !== undefined && !positive(d.movement))
      throw Error("Invalid movement for " + d.id);
    if (d.gravity !== undefined && typeof d.gravity !== "boolean")
      throw Error("Invalid gravity for " + d.id);
    if (d.spawnable !== undefined && typeof d.spawnable !== "boolean")
      throw Error("Invalid spawnable for " + d.id);
    if (d.client !== undefined) {
      if (
        !d.client ||
        typeof d.client.texture !== "string" ||
        !/^textures\/[a-z0-9_./-]+$/.test(d.client.texture) ||
        d.client.texture.split("/").includes("..") ||
        typeof d.client.geometry !== "string" ||
        !/^geometry\.[a-z0-9_.-]+$/.test(d.client.geometry) ||
        (d.client.material !== undefined &&
          (typeof d.client.material !== "string" || !/^[a-z0-9_.-]+$/.test(d.client.material))) ||
        (d.client.renderController !== undefined &&
          (typeof d.client.renderController !== "string" ||
            !/^controller\.render\.[a-z0-9_.-]+$/.test(d.client.renderController)))
      )
        throw Error("Invalid client asset references for " + d.id);
    }
    if (d.behaviors !== undefined && !Array.isArray(d.behaviors))
      throw Error("Invalid behaviors for " + d.id);
    const priorities = new Set<number>();
    const kinds = new Set<string>();
    for (const b of d.behaviors ?? []) {
      if (!b || !Number.isInteger(b.priority) || b.priority < 0 || priorities.has(b.priority))
        throw Error("Invalid or repeated behavior priority for " + d.id);
      priorities.add(b.priority);
      if (kinds.has(b.kind)) throw Error("Duplicate behavior kind for " + d.id);
      kinds.add(b.kind);
      if (b.kind === "wander") {
        if (!d.movement) throw Error("Wander requires movement for " + d.id);
        if (b.speedMultiplier !== undefined && !positive(b.speedMultiplier))
          throw Error("Invalid speedMultiplier for " + d.id);
      } else if (b.kind === "lookAtPlayer") {
        if (b.distance !== undefined && !positive(b.distance))
          throw Error("Invalid look distance for " + d.id);
        if (
          b.probability !== undefined &&
          (!Number.isFinite(b.probability) || b.probability < 0 || b.probability > 1)
        )
          throw Error("Invalid look probability for " + d.id);
      } else throw Error("Unknown entity behavior for " + d.id);
    }
  }
  return definitions;
}

/** Emit entity behavior definitions. A resource-pack client entity is supplied separately. */
export function bedrockEntities(
  c: Config,
  defs: EntityDefinition[],
  files: Files,
  target: "bedrock" | "netease",
) {
  for (const d of defs) {
    const components: Record<string, unknown> = {
      "minecraft:health": { value: d.health, max: d.health },
      "minecraft:collision_box": { width: d.size.width, height: d.size.height },
      "minecraft:physics": { has_gravity: d.gravity ?? true, has_collision: true },
    };
    if (d.movement !== undefined) {
      components["minecraft:movement"] = { value: d.movement };
      components["minecraft:movement.basic"] = {};
      components["minecraft:navigation.walk"] = { can_path_over_water: true, avoid_water: true };
    }
    for (const b of d.behaviors ?? []) addBehavior(components, b);
    const path =
      (target === "netease" ? "behavior_pack/" : c.id + "_BP/") + "entities/" + d.id + ".json";
    if (Object.keys(files).some((key) => key.toLowerCase() === path.toLowerCase()))
      throw Error("Duplicate entity resource: " + path);
    files[path] = JSON.stringify(
      {
        format_version: target === "netease" ? "1.16.0" : "1.21.0",
        "minecraft:entity": {
          description: {
            identifier: c.id + ":" + d.id,
            is_spawnable: d.spawnable ?? true,
            is_summonable: true,
          },
          components,
        },
      },
      null,
      2,
    );
    if (d.client) {
      if (!existsSync(resolve(c.root, "native", "resource", "manifest.json")))
        throw Error("Client entity requires native/resource/manifest.json: " + d.id);
      const clientPath =
        (target === "netease" ? "resource_pack/" : c.id + "_RP/") +
        "entity/" +
        d.id +
        ".entity.json";
      if (Object.keys(files).some((key) => key.toLowerCase() === clientPath.toLowerCase()))
        throw Error("Duplicate entity resource: " + clientPath);
      files[clientPath] = JSON.stringify(
        {
          format_version: "1.10.0",
          "minecraft:client_entity": {
            description: {
              identifier: c.id + ":" + d.id,
              materials: { default: d.client.material ?? "entity_alphatest" },
              textures: { default: d.client.texture },
              geometry: { default: d.client.geometry },
              render_controllers: [d.client.renderController ?? "controller.render.default"],
            },
          },
        },
        null,
        2,
      );
    }
  }
}
function addBehavior(components: Record<string, unknown>, b: EntityBehavior) {
  if (b.kind === "wander")
    components["minecraft:behavior.random_stroll"] = {
      priority: b.priority,
      speed_multiplier: b.speedMultiplier ?? 1,
    };
  else if (b.kind === "lookAtPlayer")
    components["minecraft:behavior.look_at_player"] = {
      priority: b.priority,
      look_distance: b.distance ?? 8,
      probability: b.probability ?? 0.02,
    };
}
