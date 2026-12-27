import type { SpawnDefinition } from "../../sdk/spawning.mts";
import type * as gen from "../../sdk/worldgen.mts";
import type { BlockPlan, ItemPlan, ProjectilePlan } from "../../sdk/content-plan.mts";
import type { AttributeDefinition } from "../../sdk/attributes.mts";
import type { EffectDefinition } from "../../sdk/effects.mts";
import type { EnchantmentDefinition } from "../../sdk/enchantments.mts";
import { build } from "esbuild";
import { dirname } from "node:path";
import ts from "typescript";
import { stripPreviewFunctions } from "../project/preview-syntax.mts";
import type { HudDefinition } from "../../sdk/ui/index.mts";
import type { PlayerAnimation } from "../../sdk/motion.mts";
import type { EntityPlan } from "../../sdk/entity-plan.mts";
import type { DamageTypeDefinition } from "../../sdk/combat.mts";
import type { RecipeDefinition } from "../../sdk/recipe.mts";
import type { LootTableDefinition } from "../../sdk/loot.mts";
import type { ParticleEffect, ParticleId, ParticleVariables } from "../../sdk/particles.mts";
import type { Config } from "../project/types.mts";
import { lowerUiBranches } from "./ui/branches.mts";
import { lowerPlayerHuds } from "./ui/player-hud.mts";
import { projectSources } from "./source.mts";
import { analyzeModule } from "./declarations/symbols.mts";
import { visitDeclarations } from "./declarations/walk.mts";
import { createEvaluator } from "./declarations/evaluate.mts";
import { createRegistry } from "./declarations/registry.mts";
import { resolveCall } from "./declarations/calls.mts";
export interface Declarations {
  dimensions?: gen.WorldDefinition[];
  landmarks?: ReturnType<typeof gen.defineLandmarks>[];
  worldgen?: gen.WorldgenDefinition;
  fogs?: readonly gen.Fog[];
  spawning?: readonly SpawnDefinition[];
  creativeSequence?: string[];
  rendering?: boolean;
  choices?: boolean;
  worldViews?: boolean;
  playerScale?: boolean;
  huds: HudDefinition[];
  playerAnimations?: PlayerAnimation[];
  entities: EntityPlan[];
  particles: ParticleEffect<ParticleId, ParticleVariables>[];
  blocks: BlockPlan[];
  items: ItemPlan[];
  projectiles: ProjectilePlan[];
  recipes: RecipeDefinition[];
  lootTables: LootTableDefinition[];
  damageTypes: DamageTypeDefinition[];
  attributes: AttributeDefinition[];
  effects: EffectDefinition[];
  enchantments: EnchantmentDefinition[];
}

/** Legacy explicit entry files may also be imported by the application. */
export function mergeLegacyDeclarations<T extends { id: string }>(
  discovered: T[],
  legacy: T[],
): T[] {
  const result = [...discovered];
  const seen = new Set<string>();
  const shape = (value: unknown) =>
    JSON.stringify(value, (_key, item) => (typeof item === "function" ? "<callback>" : item));
  for (const definition of legacy) {
    if (seen.has(definition.id)) throw Error("Duplicate resource identifier: " + definition.id);
    seen.add(definition.id);
    const existing = discovered.find((item) => item?.id === definition?.id);
    if (!existing) result.push(definition);
    else if (shape(existing) !== shape(definition))
      throw Error("Conflicting resource definitions: " + definition.id);
  }
  return result;
}

/** Collect resource declarations from the application module graph without executing gameplay code. */
export async function discoverDeclarations(
  c: Config,
  previewSource?: string,
  inputs?: Set<string>,
): Promise<Declarations> {
  const result = await build({
    ...(previewSource === undefined
      ? { entryPoints: [c.entry] }
      : {
          stdin: {
            contents: lowerPlayerHuds(
              c.entry,
              lowerUiBranches(c.entry, stripPreviewFunctions(ts, c.entry, previewSource)),
            ),
            sourcefile: c.entry,
            resolveDir: dirname(c.entry),
            loader: "ts",
          },
        }),
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    treeShaking: false,
    logLevel: "silent",
    external: ["@dec-development/rimeweave", "@dec-development/rimeweave/*", "@minecraft/*"],
    plugins: [projectSources(c, "compile", inputs)],
  });
  const source = ts.createSourceFile(
    "project-declarations.js",
    result.outputFiles[0].text,
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.JS,
  );

  const symbols = analyzeModule(source);
  const registry = createRegistry();
  const evaluator = createEvaluator(symbols, (node) =>
    resolveCall(node, c, symbols, registry, evaluator),
  );
  visitDeclarations(symbols, evaluator.evaluate);
  return registry.finish(symbols);
}
