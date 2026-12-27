import { validateWorlds } from "./worldgen.mts";
import type { PlayerAnimation } from "../../sdk/motion.mts";
import type { BlockPlan, ItemPlan, ProjectilePlan } from "../../sdk/content-plan.mts";
import { validateStatus } from "./status/validate.mts";
import type { AttributeDefinition } from "../../sdk/attributes.mts";
import type { EffectDefinition } from "../../sdk/effects.mts";
import type { EnchantmentDefinition } from "../../sdk/enchantments.mts";
import { validateRecipes } from "./recipes/validate.mts";
import type { RecipeDefinition } from "../../sdk/recipe.mts";
import type { Config } from "../project/types.mts";
import { validateSharedContent } from "./content/shared.mts";
import { validateProjectiles } from "./items/validate-projectiles.mts";
import { validateBlocks } from "./blocks/validate.mts";
import { validateItems } from "./items/validate.mts";
import { planCreative, type CreativePlan } from "./creative.mts";

export interface ContentDefinitions {
  landmarks?: ReturnType<typeof import("../../sdk/worldgen.mts").defineLandmarks>[];
  dimensions?: import("../../sdk/worldgen.mts").WorldDefinition[];
  creativeSequence?: string[];
  creativePlan?: CreativePlan;
  rendering?: boolean;
  choices?: boolean;
  worldViews?: boolean;
  playerScale?: boolean;
  itemUses?: { item: string; fn: string }[];
  screens?: import("./ui/screen.mts").ScreenPlan[];
  modelRigs?: Record<string, import("../../sdk/entity-model.mts").ModelRig>;
  blocks: BlockPlan[];
  items: ItemPlan[];
  playerAnimations?: PlayerAnimation[];
  projectiles?: ProjectilePlan[];
  recipes?: RecipeDefinition[];
  attributes?: AttributeDefinition[];
  effects?: EffectDefinition[];
  enchantments?: EnchantmentDefinition[];
}

export function validateContent(c: Config, definitions: ContentDefinitions): ContentDefinitions {
  const { ids, assets } = validateSharedContent(c, definitions);
  const projectiles = definitions.projectiles ?? [];
  const projectileIds = validateProjectiles(c, projectiles, ids, assets);
  validateBlocks(c, definitions.blocks, assets);
  validateItems(c, definitions, projectileIds, assets);
  validateWorlds(c.id, definitions.dimensions ?? [], definitions.landmarks);
  validateRecipes(c, definitions);
  validateStatus(c, definitions);
  const creativePlan = [...definitions.blocks, ...definitions.items].some(
    (m) => m.creative !== undefined,
  )
    ? planCreative(definitions)
    : undefined;
  return {
    ...(definitions.landmarks ? { landmarks: definitions.landmarks } : {}),
    ...(definitions.dimensions ? { dimensions: definitions.dimensions } : {}),
    ...(creativePlan ? { creativePlan } : {}),
    ...(definitions.playerScale ? { playerScale: true } : {}),
    ...(definitions.worldViews && definitions.rendering ? { worldViews: true } : {}),
    ...(definitions.choices ? { choices: true } : {}),
    ...(definitions.rendering ? { rendering: true } : {}),
    playerAnimations: definitions.playerAnimations ?? [],
    blocks: definitions.blocks,
    items: definitions.items,
    projectiles,
    recipes: definitions.recipes ?? [],
    attributes: definitions.attributes ?? [],
    effects: definitions.effects ?? [],
    enchantments: definitions.enchantments ?? [],
  };
}
