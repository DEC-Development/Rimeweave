import { box, template } from "@dec-development/rimeweave/worldgen";

// The two tower variants share a walkable plinth. Coordinates are relative to the ground.
const base = [
  box("minecraft:packed_ice", [-10, 0, -10], [10, 0, 10]),
  box("minecraft:blue_ice", [-8, 1, -8], [8, 1, 8]),
  box("minecraft:packed_ice", [-5, 2, -5], [5, 10, 5]),
  box("minecraft:air", [-4, 2, -4], [4, 9, 4]),
  box("minecraft:air", [-1, 2, -5], [1, 6, -5]),
  box("minecraft:air", [-5, 4, -1], [5, 7, 1]),
  box("minecraft:sea_lantern", [0, 9, 0]),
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
export const arch = template(
  "arch",
  box("minecraft:prismarine", [-5, 0, -2], [-3, 9, 2]),
  box("minecraft:prismarine", [3, 0, -2], [5, 9, 2]),
  box("minecraft:blue_ice", [-4, 8, -1], [4, 11, 1]),
  box("minecraft:sea_lantern", [0, 8, 0]),
  box("minecraft:snow", [-5, 12, -1], [5, 12, 1]),
);
export const spruce = template(
  "spruce",
  box("minecraft:spruce_leaves", [-2, 3, -2], [2, 4, 2]),
  box("minecraft:spruce_leaves", [-1, 5, -1], [1, 7, 1]),
  box("minecraft:spruce_leaves", [0, 8, 0]),
  box("minecraft:spruce_log", [0, 0, 0], [0, 6, 0]),
  box("minecraft:snow", [0, 9, 0]),
);
export const sapling = template(
  "pine",
  box("minecraft:spruce_leaves", [-1, 2, -1], [1, 3, 1]),
  box("minecraft:spruce_leaves", [0, 4, 0], [0, 5, 0]),
  box("minecraft:spruce_log", [0, 0, 0], [0, 3, 0]),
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
