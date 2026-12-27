import { nativeRangedProjectiles, nativeTargetFamilies } from "./entities/ai.mts";
import { validateDamageType } from "../../sdk/combat.mts";
import type { Action, Program } from "../../sdk/index.mts";
import type { Config } from "../project/types.mts";
import { validateContent } from "./content.mts";
import type { Declarations } from "./declarations.mts";
import { compileModelRigs } from "./entities/model-rig.mts";
import { compilePlayerClips } from "./entities/player-animation.mts";
import { loadEntities } from "./entities/registry.mts";
import { validateLootTables } from "./loot/validate.mts";
import { loadParticleDefinitions } from "./particles/registry.mts";
import { itemUseBindings } from "./rules/commands.mts";
import { compileScreens } from "./ui/screen.mts";
import { validateHuds } from "./ui/validate.mts";

export type PreparedContent = Awaited<ReturnType<typeof prepareContent>>;

/** Resolve cross-references once per target without modifying shared declarations. */
export async function prepareContent(c: Config, declarations: Declarations, rules?: Program) {
  if (declarations.rendering && c.mode !== "runtime")
    throw Error("World rendering requires runtime mode");
  const content = validateContent(c, declarations);
  if (content.playerAnimations?.length) compilePlayerClips(c, content.playerAnimations);
  const damageIds = new Set<string>();
  for (const type of declarations.damageTypes) {
    validateDamageType(type);
    if (damageIds.has(type.id)) throw Error("Duplicate damage type: " + type.id);
    damageIds.add(type.id);
  }

  const definitions = validateHuds(c, declarations.huds);
  const huds = definitions.filter((hud) => !hud.screen);
  const screens = compileScreens(definitions);
  if (screens.length) content.screens = screens;
  function checkScreenReferences(actions: Action[]) {
    for (const action of actions) {
      if (action.op === "if") checkScreenReferences(action.actions);
      if (action.op === "openScreen" && !screens.some((plan) => plan.id === action.id))
        throw Error("Unknown screen: " + action.id);
    }
  }
  if (rules) {
    for (const rule of rules.rules) checkScreenReferences(rule.actions);
    content.itemUses = itemUseBindings(rules).map(({ item, fn }) => ({ item, fn }));
  }

  const entities = await loadEntities(c, declarations.entities);
  content.modelRigs = compileModelRigs(c, entities);
  validateLootTables(c, declarations.lootTables, content, entities);
  const entityIds = new Set(entities.map((entity) => `${c.id}:${entity.id}`));
  const seenSpawns = new Set<string>();
  for (const definition of declarations.spawning ?? []) {
    const id = typeof definition.entity === "string" ? definition.entity : c.id + ":" + definition.entity.id;
    if (seenSpawns.has(id)) throw Error("Duplicate spawn rule: " + id);
    seenSpawns.add(id);
    for (const type of [definition.entity, ...definition.rules.flatMap(rule => rule.variants?.map(v => v.entity) ?? [])]) {
      if (type && typeof type !== "string" && !entityIds.has(c.id + ":" + type.id))
        throw Error("Unregistered spawn entity: " + type.id);
    }
  }
  const projectileIds = new Set((content.projectiles ?? []).map((p) => `${c.id}:${p.id}`));
  for (const entity of entities) {
    const states = Object.values(entity.stateMachine?.states ?? {});
    const goals = [...(entity.behaviors ?? []), ...states.flatMap((state) => state.behaviors ?? [])];
    for (const goal of goals) {
      if ("targets" in goal) {
        for (const target of goal.targets)
          if (target.includes(":") && !nativeTargetFamilies.has(target) && !entityIds.has(target))
            throw Error("Namespaced AI targets must be registered entities: " + target);
      }
      if (goal.kind === "openDoor" && entity.navigation && entity.navigation !== "walk")
        throw Error("Door navigation requires walking: " + entity.id);
      if (goal.kind === "summon" && !entityIds.has(goal.entity))
        throw Error("Summon requires a registered entity: " + goal.entity);
      if (goal.kind === "rangedAttack" && !nativeRangedProjectiles.has(goal.projectile) && !projectileIds.has(goal.projectile))
        throw Error("Ranged AI requires a registered projectile: " + goal.projectile);
    }
  }
  for (const projectile of content.projectiles ?? [])
    if (entityIds.has(`${c.id}:${projectile.id}`))
      throw Error("Projectile conflicts with entity: " + projectile.id);
  for (const block of content.blocks) {
    const id = `${c.id}:rw_storage_${block.id}`;
    if ((block.container || block.blockEntity) && (entityIds.has(id) || projectileIds.has(id)))
      throw Error("Block entity identifier conflicts: " + block.id);
  }
  const particles = await loadParticleDefinitions(c, declarations.particles);
  let worldgen = declarations.worldgen;
  if (worldgen && content.dimensions?.length) {
    const active = new Set(content.dimensions.map(d => d.id));
    // Retain the structure and its pools for manual placement and existing saves.
    worldgen = { ...worldgen, structureSets: worldgen.structureSets.filter(s => !s.fallbackFor || !active.has(s.fallbackFor.id)) };
  }
  return { content, entities, particles, huds, screens, rules, damageTypes: declarations.damageTypes, worldgen, spawning: declarations.spawning, fogs: declarations.fogs };
}
