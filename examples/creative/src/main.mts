import { defineMod } from "@dec-development/rimeweave";
import { block } from "@dec-development/rimeweave/block";
import { item } from "@dec-development/rimeweave/item";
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

export const pick = item("ice_pick", {
  name: "冰镐",
  texture: "textures/item/pickaxe",
});
export const axe = item("ice_axe", {
  name: "冰斧",
  texture: "textures/item/axe",
});
creative.arrange(gear, pick, axe);
export const ore = block("frost_ore", {
  name: "霜晶矿",
  texture: "textures/block/crystal",
  creative: creative.at(crystals, 20),
});
export const shard = item("frost_shard", {
  name: "霜晶碎片",
  texture: "textures/item/shard",
  creative: creative.before(ore),
});
export const orb = item("frost_orb", {
  name: "凝霜宝珠",
  texture: "textures/item/orb",
  creative: creative.at(crystals, 30),
});
export const sword = item("ice_sword", {
  name: "冰剑",
  texture: "textures/item/sword",
  creative: creative.vanilla("swords"),
});
export const marker = block("marker", {
  name: "内部标记",
  texture: "textures/block/frost",
  creative: false,
});

export default defineMod(({ firstSeen }) => {
  firstSeen((player) => player.message("打开创造物品栏，点顶部右箭头，再选宝珠标签。"));
});
