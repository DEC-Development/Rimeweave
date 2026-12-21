import { build } from "esbuild";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { relative, resolve, isAbsolute } from "node:path";
import { mkdirSync, unlinkSync } from "node:fs";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { Config } from "../../project/types.mts";
import { validateEntityBehavior, validateEntityStateMachine } from "./validate.mts";
import { discoverDeclarations, mergeLegacyDeclarations } from "../declarations.mts";
const require = createRequire(import.meta.url);
const positive = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0;

/** Validate auto-discovered declarations, including explicit registries from existing projects. */
export async function loadEntities(c: Config, discovered?: EntityPlan[]): Promise<EntityPlan[]> {
  const automatic = discovered ?? (await discoverDeclarations(c)).entities;
  const definitions = c.entities === undefined ? automatic : mergeLegacyDeclarations(automatic, await loadLegacyEntities(c));
  return validateEntities(c, definitions);
}

async function loadLegacyEntities(c: Config): Promise<EntityPlan[]> {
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
    plugins: [
      {
        name: "entity-build-api",
        setup(builder) {
          builder.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "entity-build",
          }));
          builder.onLoad({ filter: /.*/, namespace: "entity-build" }, () => ({
            contents: "export const world=undefined, system=undefined, entities=undefined, events=undefined, particles=undefined;",
            loader: "js",
          }));
        },
      },
    ],
  });
  let definitions: EntityPlan[];
  try {
    definitions = require(output).default;
  } finally {
    delete require.cache[output];
    unlinkSync(output);
  }
  if (!Array.isArray(definitions)) throw Error("Entity registry must export an array as default");
  return definitions;
}

function validateEntities(c: Config, definitions: EntityPlan[]): EntityPlan[] {
  const seen = new Set<string>();
  for (const d of definitions) {
    if (!d || typeof d.id !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(d.id))
      throw Error("Invalid entity id");
    if (seen.has(d.id)) throw Error("Duplicate entity id: " + d.id);
    seen.add(d.id);
    if (!positive(d.health) || !d.size || !positive(d.size.width) || !positive(d.size.height))
      throw Error("Invalid health or dimensions for " + d.id);
    if (d.knockbackResistance !== undefined && (!Number.isFinite(d.knockbackResistance) ||
        d.knockbackResistance < 0 || d.knockbackResistance > 1))
      throw Error("Invalid knockback resistance for " + d.id);
    if (d.bossBar !== undefined) {
      const bar = d.bossBar;
      if (!bar || typeof bar.name !== "string" || !bar.name.trim() ||
          (bar.range !== undefined && (!Number.isSafeInteger(bar.range) || bar.range <= 0)) ||
          (bar.darkenSky !== undefined && typeof bar.darkenSky !== "boolean"))
        throw Error("Invalid boss bar for " + d.id);
      if (bar.skin !== undefined && (!bar.skin || /['\\\r\n]/.test(bar.name) ||
          ![bar.skin.frame, bar.skin.fill].every(path => /^textures\/[a-z0-9_/-]+$/.test(path))))
        throw Error("Invalid boss bar skin or binding name for " + d.id);
    }
    if (d.movement !== undefined && !positive(d.movement))
      throw Error("Invalid movement for " + d.id);
    if (d.gravity !== undefined && typeof d.gravity !== "boolean")
      throw Error("Invalid gravity for " + d.id);
    if(d.navigation!==undefined&&!['walk','fly','swim','amphibious'].includes(d.navigation))throw Error("Invalid navigation for "+d.id);
    if(d.canClimb!==undefined&&typeof d.canClimb!=="boolean")throw Error("Invalid climbing ability for "+d.id);
    if (d.spawnable !== undefined && typeof d.spawnable !== "boolean")
      throw Error("Invalid spawnable for " + d.id);
    if(!d.client&&Object.values(d.stateMachine?.states??{}).some(state=>state.animation))throw Error("Behavior animation requires a client model: "+d.id);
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
      const properties = d.client.properties ?? [];
      if (properties.length && c.mode !== "runtime") throw Error("Viewer visuals require runtime mode");
      const keys = new Set<string>();
      for (const property of properties) {
        if (typeof property !== "function" || !/^[a-z][a-z0-9_]{0,39}$/.test(property.key))
          throw Error("Expected surface.property on " + d.id);
        if (keys.has(property.key)) throw Error("Duplicate visual property: " + property.key);
        keys.add(property.key);
      }
      const egg = d.client.spawnEgg;
      if (egg !== undefined) {
        if (d.spawnable === false) throw Error("Spawn egg on non-spawnable entity: " + d.id);
        const color = /^#[0-9a-f]{6}$/i;
        if (!egg || !color.test(egg.base) || !color.test(egg.spots))
          throw Error("Expected #RRGGBB spawn egg colors for " + d.id);
      }
      if (d.client.animations !== undefined) {
        if (!d.client.animations || typeof d.client.animations !== "object" || Array.isArray(d.client.animations) ||
          Object.entries(d.client.animations).some(([alias, id]) => !/^[a-z][a-z0-9_]*$/.test(alias) || typeof id !== "string" || !/^(animation|controller\.animation)\.[a-z0-9_.-]+$/.test(id)))
          throw Error("Invalid client animations for " + d.id);
      }
      if (d.client.animate !== undefined) {
        if (!Array.isArray(d.client.animate) || d.client.animate.some(item => {
          if (typeof item === "string") return !Object.hasOwn(d.client!.animations ?? {}, item);
          if (!item || typeof item !== "object" || Array.isArray(item)) return true;
          const entries = Object.entries(item);
          return entries.length !== 1 || !Object.hasOwn(d.client!.animations ?? {}, entries[0][0]) || typeof entries[0][1] !== "string" || !entries[0][1].trim();
        })) throw Error("Invalid client animation playback for " + d.id);
      }
    }
    validateEntityBehavior(d.id, d.movement, d.behaviors);
    validateEntityStateMachine(d);
    if (
      c.mode !== "runtime" &&
      (d.parallelActions || d.controller || [...d.behaviors??[],...Object.values(d.stateMachine?.states??{}).flatMap(state=>state.behaviors??[])].some(goal=>goal.kind==="custom") ||
        Object.values(d.events ?? {}).some((event) => event.run) ||
        Object.values(d.stateMachine?.states ?? {}).some(
          (state) => state.run || state.onEnter || state.onExit || state.onTick || state.timeline?.some(cue=>cue.run) || state.animation?.cues?.some(cue=>cue.run),
        ))
    )
      throw Error("Entity code bindings require runtime mode: " + d.id);
  }
  return definitions;
}
