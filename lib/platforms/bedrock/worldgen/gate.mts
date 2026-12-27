import type { Dimension, Vector3 as Pos } from "@minecraft/server";

export function frame(d: Dimension, p: Pos, id: string, surface?: string) {
  const { x, y, z } = p;
  if (d.getBlock({ x, y: y - 1, z })?.typeId !== id) return false;
  for (const axis of [0, 1])
    for (const offset of [1, 2]) {
      let valid = true;
      for (let i = 0; i < 4 && valid; i++)
        for (let j = 0; j < 5; j++) {
          const b = d.getBlock({
            x: x + axis * (i - offset),
            y: y - 1 + j,
            z: z + (1 - axis) * (i - offset),
          });
          if (!b || !(i === 0 || i === 3 || j === 0 || j === 4 ? b.typeId === id : surface ? b.typeId === surface : b.isAir)) {
            valid = false;
            break;
          }
        }
      if (valid) return true;
    }
  return false;
}

export function landing(d: Dimension, from: Pos): Pos {
  const { min, max } = d.heightRange;
  const { x, z } = from;
  const hazards = [
    "minecraft:fire",
    "minecraft:soul_fire",
    "minecraft:magma",
    "minecraft:cactus",
    "minecraft:campfire",
    "minecraft:soul_campfire",
    "minecraft:powder_snow",
    "minecraft:sweet_berry_bush",
  ];
  for (const [dx, dz] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const p = { x: x + dx, y: Math.min(from.y + 1, max - 1), z: z + dz };
    const hit = d.getBlockFromRay(
      { ...p, x: p.x + 0.5, z: p.z + 0.5 },
      { x: 0, y: -1, z: 0 },
      {
        maxDistance: Math.min(128, p.y - min),
        includeLiquidBlocks: true,
        includePassableBlocks: false,
      },
    );
    if (!hit || hit.block.isLiquid || hazards.includes(hit.block.typeId)) continue;
    const y = hit.block.location.y + 1;
    if (y + 1 < max && d.getBlock({ ...p, y })?.isAir && d.getBlock({ ...p, y: y + 1 })?.isAir)
      return { ...p, y };
  }
  throw Error("附近没有安全落脚点，请在平地上使用命令。");
}
