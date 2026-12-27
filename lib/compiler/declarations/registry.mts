import type { SpawnDefinition } from "../../../sdk/spawning.mts";
import { collectWorldgen } from "../vanilla-worldgen.mts";
import type * as gen from "../../../sdk/worldgen.mts";
import { creative } from "../../../sdk/creative.mts";
import type { BlockPlan, ItemPlan, ProjectilePlan } from "../../../sdk/content-plan.mts";
import type { AttributeDefinition } from "../../../sdk/attributes.mts";
import type { EffectDefinition } from "../../../sdk/effects.mts";
import type { EnchantmentDefinition } from "../../../sdk/enchantments.mts";
import type { HudDefinition } from "../../../sdk/ui/index.mts";
import type { PlayerAnimation } from "../../../sdk/motion.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { DamageTypeDefinition } from "../../../sdk/combat.mts";
import type { RecipeDefinition } from "../../../sdk/recipe.mts";
import type { LootTableDefinition } from "../../../sdk/loot.mts";
import type { ParticleEffect, ParticleId, ParticleVariables } from "../../../sdk/particles.mts";
import type { Declarations } from "../declarations.mts";
import type { ReferenceKind, ModuleSymbols } from "./symbols.mts";
export type Registry = ReturnType<typeof createRegistry>;
export function createRegistry() {
  const fogs: gen.Fog[] = [];
  const spawning: SpawnDefinition[] = [];
  const ores: gen.OreFeature[] = [];
  const features: gen.BlockFeature[] = [];
  const structures: Partial<gen.StructureDefinitions>[] = [];
  const landmarks: ReturnType<typeof gen.defineLandmarks>[] = [];

  const dimensions = new Set<gen.WorldDefinition>();
  const arrangements: ReturnType<typeof creative.arrange>[] = [];

  const playerAnimations = new Set<PlayerAnimation>();
  const entities = new Set<EntityPlan>(),
    particles = new Set<ParticleEffect<ParticleId, ParticleVariables>>();
  const huds = new Set<HudDefinition>();
  const references: { kind: ReferenceKind; id: string }[] = [];

  const lootTables = new Set<LootTableDefinition>();
  const blocks = new Set<BlockPlan>(),
    items = new Set<ItemPlan>(),
    projectiles = new Set<ProjectilePlan>(),
    recipes = new Set<RecipeDefinition>(),
    damageTypes = new Set<DamageTypeDefinition>(),
    attributes = new Set<AttributeDefinition>(),
    effects = new Set<EffectDefinition>(),
    enchantments = new Set<EnchantmentDefinition>();

  const creativeSequence: string[] = [];
  function finish({ choices, playerScale, worldViews, rendering }: ModuleSymbols): Declarations {
    const worldgen = collectWorldgen(ores, features, structures);
    const registered = {
      itemRef: items,
      blockRef: blocks,
      entityRef: entities,
      projectileRef: projectiles,
    };
    for (const { kind, id } of references) {
      if (![...registered[kind]].some((definition) => definition.id === id))
        throw Error("Unregistered " + kind + ": " + id);
    }
    const entries = new Map([...blocks, ...items].map((member) => [member.id, member]));
    for (const { destination, ids } of arrangements) {
      if (!ids.length) throw Error("Empty creative arrangement");
      ids.forEach((id, rank) => {
        const member = entries.get(id);
        if (!member) throw Error("Unregistered creative member: " + id);
        if (member.creative !== undefined) throw Error("Duplicate creative placement: " + id);
        Object.assign(member, { creative: creative.at(destination, rank) });
      });
    }
    return {
      ...(landmarks.length ? { landmarks } : {}),
      ...(fogs.length ? { fogs } : {}),
      ...(spawning.length ? { spawning } : {}),
      ...(worldgen ? { worldgen } : {}),
      ...(dimensions.size ? { dimensions: [...dimensions] } : {}),
      ...([...blocks, ...items].some((entry) => entry.creative !== undefined)
        ? { creativeSequence }
        : {}),
      ...(choices ? { choices: true } : {}),
      ...(playerScale ? { playerScale: true } : {}),
      ...(worldViews ? { worldViews: true } : {}),
      ...(rendering ? { rendering } : {}),
      huds: [...huds],
      playerAnimations: [...playerAnimations],
      entities: [...entities],
      particles: [...particles],
      blocks: [...blocks],
      items: [...items],
      projectiles: [...projectiles],
      recipes: [...recipes],
      lootTables: [...lootTables],
      damageTypes: [...damageTypes],
      attributes: [...attributes],
      effects: [...effects],
      enchantments: [...enchantments],
    };
  }

  return {
    fogs,
    spawning,
    ores,
    features,
    structures,
    landmarks,
    dimensions,
    arrangements,
    playerAnimations,
    entities,
    particles,
    huds,
    references,
    lootTables,
    blocks,
    items,
    projectiles,
    recipes,
    damageTypes,
    attributes,
    effects,
    enchantments,
    creativeSequence,
    finish,
  };
}
