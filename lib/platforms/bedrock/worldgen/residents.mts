import type { Dimension, Player } from "@minecraft/server";
import type { createGenerator, Placement } from "../../../../sdk/worldgen.mts";
import { chunk, type chunkStore } from "./chunks.mts";

type Native = typeof import("@minecraft/server");

/** Assign each resident a persistent bit, independent of the terrain recovery cursor. */
export function settle(d: Dimension, world: Native["world"], key: string, site: Placement,
  ready?: (cx: number, cz: number) => boolean) {
  const residents = site.residents ?? [];
  let mask = Number(world.getDynamicProperty(key) ?? 0);
  for (const [i, resident] of residents.entries()) {
    if (mask & (1 << i)) continue;
    let [x, y, z] = resident.at;
    for (let j = 0; j < site.turns; j++) [x, z] = [-z, x];
    x += site.x;
    y += site.y;
    z += site.z;
    if (ready && !ready(x >> 4, z >> 4)) continue;
    const floor = d.getBlock({ x, y: y - 1, z });
    if (
      !floor ||
      floor.isAir ||
      floor.isLiquid ||
      !d.getBlock({ x, y, z })?.isAir ||
      !d.getBlock({ x, y: y + 1, z })?.isAir
    )
      continue;
    d.spawnEntity(resident.typeId, { x: x + 0.5, y, z: z + 0.5 });
    mask |= 1 << i;
    world.setDynamicProperty(key, mask);
    break;
  }
}

export function populate(
  players: Player[],
  terrain: ReturnType<typeof createGenerator>,
  { world, id, prefix, verified, flag }: ReturnType<typeof chunkStore>,
) {
  const visited = new Set<string>();
  for (const player of players) {
    if (player.dimension.id !== id) continue;
    const p = player.location;
    for (const site of terrain.sites(Math.floor(p.x / 16), Math.floor(p.z / 16))) {
      if (!site.residents?.length) continue;
      const cx = Math.floor(site.x / 16),
        cz = Math.floor(site.z / 16);
      const key = prefix + "residents_" + cx + "_" + cz;
      if (visited.has(key)) continue;
      visited.add(key);
      const d = player.dimension;
      // A village may span several chunks. Wait for the streets around this
      // particular home, even when the village centre is already loaded.
      settle(d, world, key, site, (homeX, homeZ) => {
        if (!verified.has(homeX + ":" + homeZ)) return false;
        for (let x = homeX - 1; x <= homeX + 1; x++)
          for (let z = homeZ - 1; z <= homeZ + 1; z++)
            if (!flag(x, z) || !d.isChunkLoaded(chunk(x, z))) return false;
        return true;
      });
    }
  }
}
