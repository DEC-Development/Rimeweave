import { box, stamp, template } from "@dec-development/rimeweave/worldgen";

// The two tower variants share a walkable plinth. Coordinates are relative to the ground.
const base = [
  box("minecraft:stone_bricks", [-10, 0, -10], [10, 0, 10]),
  box("minecraft:polished_andesite", [-9, 0, -9], [9, 0, 9]),
  box("minecraft:prismarine", [-10, 1, -10], [-9, 3, -9]),
  box("minecraft:prismarine", [9, 1, -10], [10, 3, -9]),
  box("minecraft:prismarine", [-10, 1, 9], [-9, 3, 10]),
  box("minecraft:prismarine", [9, 1, 9], [10, 3, 10]),
  box("minecraft:sea_lantern", [-10, 4, -10], [-9, 4, -9]),
  box("minecraft:sea_lantern", [9, 4, -10], [10, 4, -9]),
  box("minecraft:sea_lantern", [-10, 4, 9], [-9, 4, 10]),
  box("minecraft:sea_lantern", [9, 4, 9], [10, 4, 10]),
  box("minecraft:blue_ice", [-8, 1, -8], [8, 1, 8]),
  box("minecraft:packed_ice", [-5, 2, -5], [5, 10, 5]),
  box("minecraft:air", [-4, 2, -4], [4, 9, 4]),
  box("minecraft:air", [-1, 2, -5], [1, 6, -5]),
  box("minecraft:air", [-5, 4, -1], [5, 7, 1]),
  box("minecraft:sea_lantern", [0, 9, 0]),
  box("minecraft:glass", [-5, 4, -1], [-5, 7, 1]),
  box("minecraft:glass", [5, 4, -1], [5, 7, 1]),
  box("minecraft:prismarine", [-5, 2, -5], [-4, 9, -4]),
  box("minecraft:prismarine", [4, 2, -5], [5, 9, -4]),
  box("minecraft:prismarine", [-5, 2, 4], [-4, 9, 5]),
  box("minecraft:prismarine", [4, 2, 4], [5, 9, 5]),
  box("minecraft:blue_ice", [-2, 7, -6], [2, 8, -6]),
  box("minecraft:sea_lantern", [0, 7, -6]),
  box("minecraft:blue_carpet", [-1, 2, -4], [1, 2, 2]),
  box("minecraft:bookshelf", [-3, 2, 4], [3, 5, 4]),
  box("minecraft:cartography_table", [0, 2, 3]),
  box("minecraft:prismarine", [-7, 10, -7], [7, 10, 7]),
  box("minecraft:blue_ice", [-5, 11, -5], [-5, 17, -5]),
  box("minecraft:blue_ice", [5, 11, -5], [5, 17, -5]),
  box("minecraft:blue_ice", [-5, 11, 5], [-5, 17, 5]),
  box("minecraft:blue_ice", [5, 11, 5], [5, 17, 5]),
];
export const beacon = template(
  "beacon",
  ...base,
  box("minecraft:packed_ice", [-6, 18, -6], [6, 18, 6]),
  box("minecraft:sea_lantern", [-1, 13, -1], [1, 16, 1]),
  box("minecraft:blue_ice", [-4, 19, -4], [4, 20, 4]),
  box("minecraft:snow", [-3, 21, -3], [3, 21, 3]),
  box("minecraft:packed_ice", [-1, 22, -1], [1, 25, 1]),
  box("minecraft:sea_lantern", [0, 26, 0]),
);
export const broken = template(
  "broken",
  ...base,
  box("minecraft:air", [0, 6, 0], [9, 19, 9]),
  box("minecraft:air", [-6, 14, 4], [-4, 18, 6]),
  box("minecraft:prismarine", [5, 2, 2], [7, 3, 6]),
  box("minecraft:packed_ice", [1, 2, 5], [4, 4, 7]),
  box("minecraft:blue_ice", [3, 2, 0], [3, 6, 0]),
);
const leaf = "minecraft:spruce_leaves",
  trunk = "minecraft:spruce_log",
  frost = "minecraft:snow_layer";
const crown = template(
  "crown",
  box(leaf, [-1, 0, 0], [1, 0, 0]),
  box(leaf, [0, 0, -1], [0, 0, 1]),
  box(leaf, [0, 1, 0], [0, 2, 0]),
  box(frost, [0, 3, 0]),
);
const skirt = template(
  "skirt",
  box(leaf, [-1, 0, -1], [1, 0, 1]),
  box(leaf, [-2, 0, 0], [2, 0, 0]),
  box(leaf, [0, 0, -2], [0, 0, 2]),
  box(leaf, [-1, 1, 0], [1, 1, 0]),
  box(leaf, [0, 1, -1], [0, 1, 1]),
  box(frost, [-2, 1, 0]),
  box(frost, [0, 1, -2]),
  box(frost, [1, 1, 1]),
);
const bough = template(
  "bough",
  box(leaf, [-2, 0, -1], [2, 0, 1]),
  box(leaf, [-1, 0, -2], [1, 0, 2]),
  box(leaf, [-3, 0, 0], [3, 0, 0]),
  box(leaf, [0, 0, -3], [0, 0, 3]),
  box(leaf, [-3, 0, 1]),
  box(leaf, [1, 0, 3]),
  box(leaf, [2, 0, -2]),
  box(leaf, [2, 1, -1]),
  box(leaf, [-2, 1, 1]),
  box(frost, [3, 1, 0]),
  box(frost, [-3, 1, 0], [-3, 1, 1]),
  box(frost, [0, 1, 3], [1, 1, 3]),
  box(frost, [0, 1, -3]),
  ...stamp(skirt, [0, 1, 0], 1),
);
export const spruce = template(
  "spruce",
  ...stamp(bough, [0, 3, 0]),
  ...stamp(bough, [0, 6, 0], 2),
  ...stamp(skirt, [0, 9, 0], 3),
  ...stamp(crown, [0, 11, 0]),
  box(trunk, [0, 0, 0], [0, 10, 0]),
  box(trunk, [-1, 0, 0]),
  box(trunk, [0, 0, 1]),
);
export const fir = template(
  "fir",
  ...stamp(bough, [0, 5, 0], 1),
  ...stamp(bough, [0, 8, 0], 3),
  ...stamp(skirt, [0, 11, 0]),
  ...stamp(skirt, [0, 13, 0], 2),
  ...stamp(crown, [0, 15, 0]),
  box(trunk, [0, 0, 0], [0, 14, 0]),
  box(trunk, [0, 4, 0], [1, 4, 0]),
  box(trunk, [-1, 7, 0], [0, 7, 0]),
  box(trunk, [0, 0, -1], [0, 1, -1]),
  box(trunk, [1, 0, 0]),
);
export const sapling = template(
  "pine",
  ...stamp(skirt, [0, 2, 0]),
  ...stamp(skirt, [0, 4, 0], 2),
  ...stamp(crown, [0, 6, 0]),
  box(trunk, [0, 0, 0], [0, 5, 0]),
);
export const fallen = template(
  "fallen",
  box(trunk, [-2, 0, 0], [2, 0, 0]),
  box("minecraft:moss_carpet", [-2, 1, 0], [0, 1, 0]),
  box(trunk, [1, 1, 0]),
  box("minecraft:mossy_cobblestone", [-1, 0, -1]),
);
export const bush = template(
  "bush",
  box(leaf, [0, 0, -1], [0, 0, 1]),
  box(leaf, [-1, 0, 0], [1, 0, 0]),
  box(leaf, [0, 1, 0]),
  box(frost, [0, 2, 0]),
);
const buttress = template(
  "buttress",
  box("minecraft:mossy_cobblestone", [-2, 0, -2], [2, 1, 2]),
  box("minecraft:stone_bricks", [-1, 2, -1], [1, 8, 1]),
  box("minecraft:prismarine", [0, 2, -1], [0, 7, -1]),
  box("minecraft:sea_lantern", [0, 5, -1]),
  box("minecraft:stone_bricks", [-2, 9, -2], [2, 9, 2]),
  box("minecraft:packed_ice", [-1, 10, -1], [1, 11, 1]),
  box("minecraft:blue_ice", [0, 12, 0], [0, 14, 0]),
);
export const arch = template(
  "arch",
  ...stamp(buttress, [-5, 0, 0]),
  ...stamp(buttress, [5, 0, 0]),
  box("minecraft:stone_bricks", [-3, 7, -1], [-3, 9, 1]),
  box("minecraft:stone_bricks", [3, 7, -1], [3, 9, 1]),
  box("minecraft:prismarine", [-3, 9, -1], [3, 10, 1]),
  box("minecraft:blue_ice", [-2, 11, -1], [2, 11, 1]),
  box("minecraft:sea_lantern", [0, 8, 0]),
  box("minecraft:polished_andesite", [-2, 0, -6], [2, 0, 6]),
  box("minecraft:mossy_cobblestone", [4, 0, -6], [5, 2, -5]),
  box("minecraft:stone_bricks", [-5, 0, 5], [-4, 1, 6]),
);
export const spire = template(
  "spire",
  box("minecraft:blue_ice", [-2, 0, -2], [2, 2, 2]),
  box("minecraft:packed_ice", [-1, 3, -1], [1, 7, 1]),
  box("minecraft:blue_ice", [0, 8, 0], [0, 11, 0]),
  box("minecraft:packed_ice", [2, 2, 0], [2, 5, 0]),
);
export const outcrop = template(
  "outcrop",
  box("minecraft:stone", [-1, 0, -1], [1, 1, 1]),
  box("minecraft:packed_ice", [0, 2, 0], [0, 3, 0]),
);
