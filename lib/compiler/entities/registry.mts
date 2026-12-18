import { build } from "esbuild";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { relative, resolve, isAbsolute } from "node:path";
import { mkdirSync, unlinkSync } from "node:fs";
import type { EntityDefinition } from "../../../sdk/entity.mts";
import type { Config } from "../../project/types.mts";
import { validateEntityBehavior, validateEntityStateMachine } from "./validate.mts";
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
    plugins: [
      {
        name: "entity-build-api",
        setup(builder) {
          builder.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "entity-build",
          }));
          builder.onLoad({ filter: /.*/, namespace: "entity-build" }, () => ({
            contents: "export const world=undefined, system=undefined, entities=undefined;",
            loader: "js",
          }));
        },
      },
    ],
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
    validateEntityBehavior(d.id, d.movement, d.behaviors);
    validateEntityStateMachine(d);
    if (
      c.mode !== "runtime" &&
      (d.controller ||
        Object.values(d.events ?? {}).some((event) => event.run) ||
        Object.values(d.stateMachine?.states ?? {}).some(
          (state) => state.onEnter || state.onExit || state.onTick,
        ))
    )
      throw Error("Entity code bindings require runtime mode: " + d.id);
  }
  return definitions;
}
