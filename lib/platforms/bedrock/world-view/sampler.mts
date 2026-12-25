import { type Player, type Vector3 } from "@dec-development/rimeweave/runtime";
import {windowDepth,type Reader} from "./window.mts";
import { palette } from "./palette.mts";
import { water } from "./project.mts";
function material(id: string | undefined) {
  if (!id) return 0;
  const name = id.replace(/^minecraft:/, "");
  if (/^(air|cave_air|void_air|vine|seagrass|kelp|snow_layer)$/.test(name)) return 0;
  if (name === "water" || name === "flowing_water") return water;
  return (
    palette[name] ??
    (name.endsWith("_leaves")
      ? palette.oak_leaves
      : name.endsWith("_log")
        ? palette.oak_log
        : palette.stone)
  );
}
export interface BlockCache {
  dirty: boolean;
  cursor: number;
  cells: number[];
  cache: Map<number, { tile: number; tick: number }>;
}
export function sampler(
  p: Player,
  view: BlockCache,
  tick: number,
  position: (x: number, y: number, z: number) => Vector3,
): Reader {
  const dim = p.dimension;
  let fresh = 32;
  const fetch = (x: number, y: number, z: number, key: number) => {
    fresh--;
    const pos = position(x, y, z);
    const old = view.cache.get(key);
    let tile = old?.tile ?? 0;
    try {
      const block = dim.getBlock(pos);
      const id = block?.typeId;
      if (id)
        tile = material(
          (id === "minecraft:tall_grass" || id === "minecraft:large_fern") &&
            block?.states?.upper_block_bit
            ? id + "_upper"
            : id,
        );
    } catch {
      // Retain the last loaded block when the chunk temporarily unloads.
    }
    if (!old) view.cells.push(key);
    if (old && old.tile !== tile) view.dirty = true;
    view.cache.set(key, { tile, tick });
    return tile;
  };
  // Refresh in place. An exhausted read budget must never erase cached geometry.
  for (let i = 0; i < 8 && view.cells.length; i++) {
    view.cursor %= view.cells.length;
    const key = view.cells[view.cursor];
    if (tick - view.cache.get(key)!.tick < 10) break;
    view.cursor++;
    fetch((key % 57) - 27, (Math.floor(key / 57) % 15) - 5, Math.floor(key / 855), key);
  }
  return (x, y, z) => {
    if (x < -27 || x >= 30 || y < -5 || y >= 10 || z < 0 || z >= windowDepth) return 0;
    const key = x + 27 + 57 * (y + 5 + 15 * z),
      old = view.cache.get(key);
    if (old) return old.tile;
    if (fresh <= 0) {
      view.dirty = true;
      return -1;
    }
    return fetch(x, y, z, key);
  };
}
