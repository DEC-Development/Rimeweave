import { item } from "@dec-development/rimeweave/item";

export const pickaxe = item("frost_pickaxe", {
  name: "Frost Pickaxe",
  texture: "textures/item/pickaxe",
  tool: { kind: "pickaxe", tier: "iron", miningSpeed: 9, enchantability: 18 },
  weapon: { attackDamage: 5 },
  durability: 400,
  repair: { items: ["minecraft:iron_ingot"] },
});

export const sword = item("frost_sword", {
  name: "Frost Sword",
  texture: "textures/item/sword",
  tool: { kind: "sword", tier: "diamond" },
  weapon: { attackDamage: 9 },
  durability: 800,
  repair: { items: ["minecraft:diamond"] },
});
export const axe = item("frost_axe", {
  texture: "textures/item/axe",
  tool: { kind: "axe", tier: "iron" },
  weapon: { attackDamage: 8 },
});
export const shovel = item("frost_shovel", {
  texture: "textures/item/shovel",
  tool: { kind: "shovel", tier: "stone", miningSpeed: 6 },
});
export const hoe = item("frost_hoe", {
  texture: "textures/item/hoe",
  tool: { kind: "hoe", tier: "iron" },
});
