import { defineMod } from "@dec-development/rimeweave";
import { defineItem } from "@dec-development/rimeweave/item";

export const pickaxe = defineItem({
  id: "frost_pickaxe",
  displayName: "Frost Pickaxe",
  texture: "textures/item/pickaxe",
  tool: { kind: "pickaxe", tier: "iron", miningSpeed: 9, enchantability: 18 },
  weapon: { attackDamage: 5 },
  durability: 400,
  repair: { items: ["minecraft:iron_ingot"] },
});

export const sword = defineItem({
  id: "frost_sword",
  displayName: "Frost Sword",
  texture: "textures/item/sword",
  tool: { kind: "sword", tier: "diamond" },
  weapon: { attackDamage: 9 },
  durability: 800,
  repair: { items: ["minecraft:diamond"] },
});
export const axe = defineItem({
  id: "frost_axe",
  texture: "textures/item/axe",
  tool: { kind: "axe", tier: "iron" },
  weapon: { attackDamage: 8 },
});
export const shovel = defineItem({
  id: "frost_shovel",
  texture: "textures/item/shovel",
  tool: { kind: "shovel", tier: "stone", miningSpeed: 6 },
});
export const hoe = defineItem({
  id: "frost_hoe",
  texture: "textures/item/hoe",
  tool: { kind: "hoe", tier: "iron" },
});

export default defineMod(({ firstSeen }) => firstSeen((player) => player.message("Winter Tools")));
