import type { Dimension } from "@minecraft/server";
import type { Point, WorldDefinition, Write } from "../../../../sdk/worldgen.mts";
import { seedKey } from "../../../../sdk/worldgen/terrain.mts";

type Native = typeof import("@minecraft/server");
const pos = ([x, y, z]: Point) => ({ x, y, z });
export const chunk = (x: number, z: number) => ({ x: x * 16 + 8, y: 1, z: z * 16 + 8 });
export const blockBudget = 4096;

export function cost(op: Write) {
  // A structure is atomic. Reserve a whole tick for it, even for a small template.
  if (op.kind === "structure") return blockBudget;
  if (op.kind === "points") return op.points.length;
  return (op.to[0] - op.from[0] + 1) * (op.to[1] - op.from[1] + 1) * (op.to[2] - op.from[2] + 1);
}

export function emptyChunk(api: Native, d: Dimension, x: number, z: number) {
  const { min, max } = d.heightRange;
  // A missing sample alone could be a player's mine. Refuse to scan unloaded space.
  const sample = d.getBlock(chunk(x, z));
  if (!sample) return undefined;
  if (!sample.isAir) return false;
  // A raised floor leaves Y1 empty even in a completed chunk. Check the surface before scanning volumes.
  const top = d.getTopmostBlock?.({ x: x * 16 + 8, z: z * 16 + 8 });
  if (top && !top.isAir) return false;
  for (let y = min; y < max; y += 64) {
    const volume = new api.BlockVolume(
      { x: x * 16, y, z: z * 16 },
      { x: x * 16 + 15, y: Math.min(max, y + 64) - 1, z: z * 16 + 15 },
    );
    if (d.containsBlock(volume, { excludeTypes: ["minecraft:air"] }, false)) return false;
  }
  return true;
}

export function chunkStore(api: Native, ns: string, def: WorldDefinition) {
  const { world } = api,
    id = ns + ":" + def.id,
    prefix = "wg_" + def.id + "_";
  const signature =
    seedKey(
      "2:" +
        JSON.stringify({
          ...def,
          portal: def.portal && { ...def.portal, command: undefined },
          terrain: { ...def.terrain, radius: 0, writesPerTick: 0 },
        }),
    ) >>> 0;
  // A persisted completion bit is only a hint until the chunk has been read back.
  const verified = new Map<string, number>();
  const regions = new Map<string, string>();

  function flag(x: number, z: number, mark?: boolean) {
    const key = prefix + Math.floor(x / 32) + "_" + Math.floor(z / 32);
    const bits = regions.get(key) ?? String(world.getDynamicProperty(key) ?? "");
    if (regions.size >= 256) regions.clear();
    regions.set(key, bits);
    const i = (z & 31) * 32 + (x & 31);
    if (mark !== undefined) {
      const updated = bits.padEnd(i, "0").slice(0, i) + (mark ? "1" : "0") + bits.slice(i + 1);
      world.setDynamicProperty(key, updated);
      regions.set(key, updated);
    }
    return bits[i] === "1";
  }

  function write(d: Dimension, op: Write) {
    if (op.kind === "structure")
      world.structureManager.place(op.name.includes(":") ? op.name : id + "/" + op.name, d, pos(op.at), {
        includeEntities: false,
      });
    else
      d.fillBlocks(
        op.kind === "fill"
          ? new api.BlockVolume(pos(op.from), pos(op.to))
          : new api.ListBlockVolume(op.points.map(pos)),
        op.block.startsWith("minecraft:") && op.block.endsWith("_leaves")
          ? api.BlockPermutation.resolve(op.block, { persistent_bit: true }) : op.block,
      );
  }

  return { world, id, prefix, signature, verified, flag, write };
}
