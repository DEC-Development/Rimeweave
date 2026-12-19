import type { BlockStateValue } from "./block.mts";
import type { Dimension, Vector3 } from "./game.mts";

export interface MultiblockCell {
  readonly offset: readonly [x: number, y: number, z: number];
  readonly typeId: `${string}:${string}`;
  readonly states?: Readonly<Record<string, BlockStateValue>>;
}

export type BlockRotation = 0 | 90 | 180 | 270;

function rotated([x, y, z]: MultiblockCell["offset"], rotation: BlockRotation): Vector3 {
  switch (rotation) {
    case 0:
      return { x, y, z };
    case 90:
      return { x: -z, y, z: x };
    case 180:
      return { x: -x, y, z: -z };
    case 270:
      return { x: z, y, z: -x };
  }
}

/** A player-built structure checked against real, loaded block states. */
export function defineMultiblock(cells: readonly MultiblockCell[]) {
  if (!cells.length) throw Error("A multiblock must have at least one cell");
  const seen = new Set<string>();
  for (const cell of cells) {
    const key = cell.offset.join(",");
    if (cell.offset.length !== 3 || !cell.offset.every(Number.isSafeInteger) || seen.has(key))
      throw Error("Invalid or duplicate multiblock offset: " + key);
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(cell.typeId))
      throw Error("Invalid multiblock type: " + cell.typeId);
    seen.add(key);
  }
  function locations(origin: Vector3, rotation: BlockRotation = 0) {
    if (![origin.x, origin.y, origin.z].every(Number.isSafeInteger))
      throw Error("Multiblock origins must use integer block coordinates");
    return cells.map((cell) => {
      const offset = rotated(cell.offset, rotation);
      return {
        cell,
        position: { x: origin.x + offset.x, y: origin.y + offset.y, z: origin.z + offset.z },
      };
    });
  }
  function matches(
    dimension: Pick<Dimension, "getBlock">,
    origin: Vector3,
    rotation: BlockRotation = 0,
  ) {
    return locations(origin, rotation).every(({ cell, position }) => {
      const block = dimension.getBlock(position);
      return (
        block?.typeId === cell.typeId &&
        Object.entries(cell.states ?? {}).every(([key, value]) => block.states[key] === value)
      );
    });
  }
  /** Discover a complete structure when the player interacts with any of its cells. */
  function find(dimension: Pick<Dimension, "getBlock">, position: Vector3) {
    const current = dimension.getBlock(position);
    const candidates = cells.filter(
      (cell) =>
        current?.typeId === cell.typeId &&
        Object.entries(cell.states ?? {}).every(([key, value]) => current.states[key] === value),
    );
    for (const rotation of [0, 90, 180, 270] as const)
      for (const cell of candidates) {
        const offset = rotated(cell.offset, rotation),
          origin = { x: position.x - offset.x, y: position.y - offset.y, z: position.z - offset.z };
        if (matches(dimension, origin, rotation)) return { origin, rotation };
      }
    return undefined;
  }
  return { locations, matches, find };
}
