import { defineMod } from "@dec-development/rimeweave";
import { defineBlock } from "@dec-development/rimeweave/block";
import { defineItem } from "@dec-development/rimeweave/item";
import { creative } from "@dec-development/rimeweave/creative";

const expedition = creative.tab("expedition", "冬境远征", {
  fallback: "materials",
  icon: "frost_orb",
});
const gear = creative.group("gear", "远征工具", { in: expedition, order: 20 });
const crystals = creative.group("crystals", "霜晶", {
  in: expedition,
  order: 10,
  icon: "frost_orb",
});

export const pick = defineItem({
  id: "ice_pick",
  displayName: "冰镐",
  texture: "textures/item/pickaxe",
});
export const axe = defineItem({
  id: "ice_axe",
  displayName: "冰斧",
  texture: "textures/item/axe",
});
creative.arrange(gear, pick, axe);
export const ore = defineBlock({
  id: "frost_ore",
  displayName: "霜晶矿",
  texture: "textures/block/crystal",
  creative: creative.at(crystals, 20),
});
export const shard = defineItem({
  id: "frost_shard",
  displayName: "霜晶碎片",
  texture: "textures/item/shard",
  creative: creative.before(ore),
});
export const orb = defineItem({
  id: "frost_orb",
  displayName: "凝霜宝珠",
  texture: "textures/item/orb",
  creative: creative.at(crystals, 30),
});
export const sword = defineItem({
  id: "ice_sword",
  displayName: "冰剑",
  texture: "textures/item/sword",
  creative: creative.vanilla("swords"),
});
export const marker = defineBlock({
  id: "marker",
  displayName: "内部标记",
  texture: "textures/block/frost",
  creative: false,
});

export default defineMod(({ firstSeen }) => {
  firstSeen((player) => player.message("打开创造物品栏，点顶部右箭头，再选宝珠标签。"));
});
