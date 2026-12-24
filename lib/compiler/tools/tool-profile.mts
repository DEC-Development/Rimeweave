import type { ItemPlan } from "../../../sdk/content-plan.mts";
import type { ItemId, ToolKind, ToolTier } from "../../../sdk/item.mts";

const tierData = {
  wood: {
    durability: 59,
    speed: 2,
    enchantability: 15,
    level: 0,
    bonus: 0,
    repair: [
      "minecraft:oak_planks",
      "minecraft:spruce_planks",
      "minecraft:birch_planks",
      "minecraft:jungle_planks",
      "minecraft:acacia_planks",
      "minecraft:dark_oak_planks",
      "minecraft:mangrove_planks",
      "minecraft:cherry_planks",
      "minecraft:bamboo_planks",
      "minecraft:crimson_planks",
      "minecraft:warped_planks",
    ],
  },
  stone: {
    durability: 131,
    speed: 4,
    enchantability: 5,
    level: 1,
    bonus: 1,
    repair: ["minecraft:cobblestone", "minecraft:blackstone", "minecraft:cobbled_deepslate"],
  },
  iron: {
    durability: 250,
    speed: 6,
    enchantability: 14,
    level: 2,
    bonus: 2,
    repair: ["minecraft:iron_ingot"],
  },
  diamond: {
    durability: 1561,
    speed: 8,
    enchantability: 10,
    level: 3,
    bonus: 3,
    repair: ["minecraft:diamond"],
  },
  gold: {
    durability: 32,
    speed: 12,
    enchantability: 22,
    level: 0,
    bonus: 0,
    repair: ["minecraft:gold_ingot"],
  },
  netherite: {
    durability: 2031,
    speed: 9,
    enchantability: 15,
    level: 4,
    bonus: 4,
    repair: ["minecraft:netherite_ingot"],
  },
} as const satisfies Record<
  ToolTier,
  {
    durability: number;
    speed: number;
    enchantability: number;
    level: number;
    bonus: number;
    repair: readonly ItemId[];
  }
>;
const kinds = {
  sword: { baseDamage: 4, attackSpeed: 1.6, onHit: 1, onMine: 2 },
  pickaxe: { baseDamage: 2, attackSpeed: 1.2, onHit: 2, onMine: 1 },
  axe: { baseDamage: 5, attackSpeed: 1, onHit: 2, onMine: 1 },
  shovel: { baseDamage: 2, attackSpeed: 1, onHit: 2, onMine: 1 },
  hoe: { baseDamage: 1, attackSpeed: 4, onHit: 2, onMine: 1 },
} as const satisfies Record<
  ToolKind,
  { baseDamage: number; attackSpeed: number; onHit: number; onMine: number }
>;

export function toolProfile(item: ItemPlan) {
  if (!item.tool && !item.weapon) return undefined;
  const kind = item.tool ? item.tool.kind : "sword";
  const tier = item.tool?.tier ?? "iron";
  if (!Object.hasOwn(tierData, tier) || !Object.hasOwn(kinds, kind))
    throw Error("Invalid tool category or tier: " + item.id);
  const material = tierData[tier],
    behavior = kinds[kind];
  return {
    kind,
    tier,
    level: material.level,
    durability: item.durability ?? material.durability,
    miningSpeed: item.tool?.miningSpeed ?? material.speed,
    effectiveAgainst: {
      ...(kind === "sword" ? { "minecraft:cobweb": 15, "minecraft:bamboo": 10 } : {}),
      ...item.tool?.effectiveAgainst,
    } as Record<string, number>,
    attackDamage: item.weapon?.attackDamage ?? behavior.baseDamage + material.bonus,
    attackSpeed: behavior.attackSpeed,
    enchantability: item.tool?.enchantability ?? material.enchantability,
    onHit: item.wear?.onHit ?? behavior.onHit,
    onMine: item.wear?.onMine ?? behavior.onMine,
    nativeHit: behavior.onHit,
    nativeMine: behavior.onMine,
    repairItems: item.repair?.items ?? material.repair,
    nativeRepair: material.repair as readonly ItemId[],
  };
}
export function maxDurability(item: ItemPlan): number | undefined {
  if (item.tool?.unbreakable) return undefined;
  return toolProfile(item)?.durability ?? item.durability ?? (item.ranged ? item.ranged.kind === "bow" ? 384 : 465 : undefined);
}
export function repairIngredients(item: ItemPlan): readonly ItemId[] {
  return toolProfile(item)?.repairItems ?? item.repair?.items ?? [];
}
