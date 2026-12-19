import "./tools.mts";
import "./ranged-weapons.mts";
import { defineItem } from "@dec-development/rimeweave/item";
import { world } from "@dec-development/rimeweave/runtime";

export const frostStew = defineItem({
  id: "frost_stew",
  displayName: "Frost Stew",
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

export const frostFocus = defineItem({
  id: "frost_focus",
  displayName: "Frost Focus",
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

export const frostHelmet = defineItem({
  id: "frost_helmet",
  displayName: "Frost Helmet",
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

export const frostChestplate = defineItem({
  id: "frost_chestplate",
  displayName: "Frost Chestplate",
  texture: "textures/item/chestplate",
  durability: 320,
  equipment: { slot: "chest", protection: 6, enchantability: 12, texture: "textures/armor/frost" },
});

export const frostLeggings = defineItem({
  id: "frost_leggings",
  displayName: "Frost Leggings",
  texture: "textures/item/leggings",
  durability: 300,
  equipment: {
    slot: "legs",
    protection: 5,
    enchantability: 12,
    texture: "textures/armor/frost_legs",
  },
});

export const frostBoots = defineItem({
  id: "frost_boots",
  displayName: "Frost Boots",
  texture: "textures/item/boots",
  durability: 180,
  equipment: { slot: "feet", protection: 2, enchantability: 12, texture: "textures/armor/frost" },
});

export const frostCharm = defineItem({
  id: "frost_charm",
  displayName: "Frost Charm",
  texture: "textures/item/charm",
  equipment: { slot: "offhand" },
  onEquip(self, player) {
    world.sendMessage(player.name + " equipped a frost charm");
  },
  onUnequip(self, player) {
    world.sendMessage(player.name + " removed a frost charm");
  },
});
