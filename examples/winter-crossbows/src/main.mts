import { defineMod } from "@dec-development/rimeweave";
import { defineItem, defineProjectile } from "@dec-development/rimeweave/item";
import { defineRecipe } from "@dec-development/rimeweave/recipe";

// 重弩默认使用原版箭。拉弦和装填贴图按物品贴图名称自动查找。
export const ironCrossbow = defineItem({
  id: "iron_crossbow",
  displayName: "重弩",
  texture: "textures/item/iron_crossbow",
  durability: 512,
  ranged: {
    kind: "crossbow",
    chargeTicks: 20,
    enchantability: 20,
    appearance: { pulling: 4, loaded: true },
  },
});

// 日光箭随飞行时间增伤，最多增长六次，命中后燃烧八秒。
export const sunlightProjectile = defineProjectile({
  id: "sunlight_projectile",
  texture: "textures/item/sunlight_arrow",
  damage: 25,
  speed: 2.25,
  gravity: 0.005,
  igniteTicks: 160,
  damageGrowth: { multiplier: 1.25, steps: 6 },
});

export const sunlightArrow = defineItem({
  id: "sunlight_arrow",
  displayName: "日光箭矢",
  texture: "textures/item/sunlight_arrow",
  projectile: sunlightProjectile.id,
  allowOffhand: true,
});

// 日光弩优先使用日光箭，也兼容背包里的原版箭。
export const sunlightCrossbow = defineItem({
  id: "sunlight_crossbow",
  displayName: "日光弩",
  texture: "textures/item/sunlight_crossbow",
  durability: 1024,
  ranged: {
    kind: "crossbow",
    ammunition: [sunlightArrow.id, "minecraft:arrow"],
    chargeTicks: 30,
    enchantability: 20,
    appearance: { pulling: 4, loaded: true },
  },
});

defineRecipe({
  id: "iron_crossbow",
  kind: "shaped",
  pattern: ["SII", "ICW", "IWI"],
  key: {
    S: "minecraft:spyglass",
    I: "minecraft:iron_ingot",
    C: "minecraft:crossbow",
    W: "minecraft:string",
  },
  result: { item: ironCrossbow.id },
});

export default defineMod(({ firstSeen }) => {
  firstSeen((player) => {
    player.give("winter_crossbows:iron_crossbow");
    player.give("winter_crossbows:sunlight_crossbow");
    player.give("winter_crossbows:sunlight_arrow", 32);
    player.give("minecraft:arrow", 32);
  });
});
