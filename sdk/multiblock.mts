import type { BlockStateValue } from "./block.mts";
import type { Dimension, Vector3 } from "./game.mts";

export interface MultiblockCell {
  readonly offset: readonly [x: number, y: number, z: number];
  readonly typeId: `${string}:${string}`;
  readonly states?: Readonly<Record<string, BlockStateValue>>;
}

export type BlockRotation = 0 | 90 | 180 | 270;
export type MultiblockStatus = "complete" | "incomplete" | "unloaded";
export type MultiblockPlacement = { readonly placed: true } |
  { readonly placed: false; readonly reason: "occupied" | "unloaded"; readonly position: Vector3 };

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
    return inspect(dimension, origin, rotation) === "complete";
  }
  function inspect(dimension: Pick<Dimension, "getBlock">, origin: Vector3, rotation: BlockRotation = 0): MultiblockStatus {
    let complete = true;
    for (const { cell, position } of locations(origin, rotation)) {
      const block = dimension.getBlock(position);
      if (!block) return "unloaded";
      if (block.typeId !== cell.typeId ||
          !Object.entries(cell.states ?? {}).every(([key, value]) => block.states[key] === value))
        complete = false;
    }
    return complete ? "complete" : "incomplete";
  }
  /** Assemble into loaded air cells. A failed write rolls back all preceding writes. */
  function place(dimension: Pick<Dimension, "getBlock" | "setBlock">, origin: Vector3,
    rotation: BlockRotation = 0): MultiblockPlacement {
    const parts = locations(origin, rotation);
    for (const { position } of parts) {
      const current = dimension.getBlock(position);
      if (!current) return { placed: false, reason: "unloaded", position };
      if (current.typeId !== "minecraft:air") return { placed: false, reason: "occupied", position };
    }
    const written: Vector3[] = [];
    try {
      for (const { cell, position } of parts) {
        if (dimension.getBlock(position)?.typeId !== "minecraft:air")
          throw Error("Multiblock destination changed during placement");
        // Include a write that might throw after actually changing the block.
        written.push(position);
        dimension.setBlock(position, cell.typeId, cell.states);
      }
      if (!matches(dimension, origin, rotation)) throw Error("Multiblock placement did not produce the requested structure");
      return { placed: true };
    } catch (error) {
      const failures: unknown[] = [];
      for (const position of written.reverse()) {
        try {
          const current = dimension.getBlock(position);
          if (current?.typeId !== "minecraft:air") dimension.setBlock(position, "minecraft:air");
          if (dimension.getBlock(position)?.typeId !== "minecraft:air") throw Error("Multiblock rollback failed");
        } catch (failure) { failures.push(failure); }
      }
      if (failures.length) throw new AggregateError([error, ...failures], "Multiblock placement and rollback failed");
      throw error;
    }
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
  return { locations, inspect, matches, find, place };
}
