import "./tools.mts";
import "./ranged-weapons.mts";
import { item } from "@dec-development/rimeweave/item";
import { world } from "@dec-development/rimeweave/runtime";

export const frostStew = item("frost_stew", {
  name: "Frost Stew",
  texture: "textures/item/stew",
  maxStackSize: 1,
  food: {
    nutrition: 6,
    saturationModifier: 0.6,
    alwaysEdible: true,
    convertsTo: "minecraft:bowl",
  },
  cooldown: 40,
  use: { durationTicks: 24, animation: "eat" },
  onUse(self, player) {
    world.sendMessage(player.name + " started eating");
  },
  onConsume(self, player) {
    world.sendMessage(player.name + " finished the stew");
  },
});

export const frostFocus = item("frost_focus", {
  name: "Frost Focus",
  texture: "textures/item/focus",
  model: { geometry: "models/item/focus.geo.json", texture: "textures/item/focus_model" },
  handEquipped: true,
  maxStackSize: 1,
  cooldown: 60,
  use: { durationTicks: 30, animation: "bow" },
  onUse(self, player) {
    world.sendMessage(player.name + " began charging");
  },
  onUseComplete(self, player) {
    world.sendMessage(player.name + " released frost");
  },
});

export const frostHelmet = item("frost_helmet", {
  name: "Frost Helmet",
  texture: "textures/item/helmet",
  durability: 220,
  equipment: {
    slot: "head",
    protection: 3,
    enchantability: 12,
    texture: "textures/armor/frost",
    geometry: "models/armor/frost_helmet.geo.json",
  },
  onEquip(self, player, { slot }) {
    world.sendMessage(player.name + " equipped frost armor in " + slot);
  },
  onUnequip(self, player, { slot }) {
    world.sendMessage(player.name + " removed frost armor from " + slot);
  },
});

export const frostChestplate = item("frost_chestplate", {
  name: "Frost Chestplate",
  texture: "textures/item/chestplate",
  durability: 320,
  equipment: { slot: "chest", protection: 6, enchantability: 12, texture: "textures/armor/frost" },
});

export const frostLeggings = item("frost_leggings", {
  name: "Frost Leggings",
  texture: "textures/item/leggings",
  durability: 300,
  equipment: {
    slot: "legs",
    protection: 5,
    enchantability: 12,
    texture: "textures/armor/frost_legs",
  },
});

export const frostBoots = item("frost_boots", {
  name: "Frost Boots",
  texture: "textures/item/boots",
  durability: 180,
  equipment: { slot: "feet", protection: 2, enchantability: 12, texture: "textures/armor/frost" },
});

export const frostCharm = item("frost_charm", {
  name: "Frost Charm",
  texture: "textures/item/charm",
  equipment: { slot: "offhand" },
  onEquip(self, player) {
    world.sendMessage(player.name + " equipped a frost charm");
  },
  onUnequip(self, player) {
    world.sendMessage(player.name + " removed a frost charm");
  },
});
