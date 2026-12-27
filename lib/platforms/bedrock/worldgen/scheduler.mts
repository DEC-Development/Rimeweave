import type { Player } from "@minecraft/server";
import { createGenerator, type WorldDefinition, type Write } from "../../../../sdk/worldgen.mts";
import { blockBudget, chunk, chunkStore, cost, emptyChunk } from "./chunks.mts";
import { populate } from "./residents.mts";

type Native = typeof import("@minecraft/server");
type Task = {
  x: number;
  z: number;
  priority: number;
  gen?: Generator<Write>;
  cursor: number;
  pending?: Write;
  emptyAt?: number;
};

export function scheduler(api: Native, ns: string, def: WorldDefinition) {
  const store = chunkStore(api, ns, def);
  const { world, id, prefix, signature, verified, flag, write } = store;
  const queue = new Map<string, Task>();
  let terrain: ReturnType<typeof createGenerator> | undefined;
  const populated = def.structures.some((s) => s.residents?.length);

  function request(x: number, z: number, priority: number) {
    const key = x + ":" + z;
    const task = queue.get(key);
    if (task) task.priority = Math.min(task.priority, priority);
    else if (!verified.has(key)) queue.set(key, { x, z, priority, cursor: 0 });
  }

  function step(players: Player[], tick: number) {
    if (tick % 5 === 0) {
      for (const [key, until] of verified) if (tick >= until) verified.delete(key);
      for (const task of queue.values()) if (task.priority >= 0) task.priority = Infinity;
      for (const player of players)
        if (player.dimension.id === id) {
          const p = player.location,
            r = def.terrain.radius;
          for (let z = -r; z <= r; z++)
            for (let x = -r; x <= r; x++)
              request(Math.floor(p.x / 16) + x, Math.floor(p.z / 16) + z, x * x + z * z);
        }
      for (const [key, task] of queue) if (!Number.isFinite(task.priority)) queue.delete(key);
    }
    if (tick % 10 === 0) {
      try {
        if (terrain && populated) populate(players, terrain, store);
      } catch (e) {
        console.warn("[Residents] " + id + " " + e);
      }
    }
    if (!queue.size) return;
    terrain ??= createGenerator(def, world.seed, block => !!api.BlockTypes.get(block));
    const d = world.getDimension(id);
    let left = def.terrain.writesPerTick,
      remaining = blockBudget,
      checks = 6;
    for (const [key, task] of [...queue].sort((a, b) => a[1].priority - b[1].priority)) {
      if (left <= 0 || remaining <= 0) break;
      const { x, z } = task;
      if (!d.isChunkLoaded(chunk(x, z))) {
        queue.delete(key);
        continue;
      }
      const progress = prefix + "work_" + x + "_" + z;
      try {
        if (!task.gen) {
          const saved = String(world.getDynamicProperty(progress) ?? "").split(":");
          const complete = flag(x, z);
          if (complete || saved[0]) {
            if (checks <= 0 || (task.emptyAt !== undefined && tick - task.emptyAt < 3)) continue;
            checks--;
            const empty = emptyChunk(api, d, x, z);
            if (empty === undefined) {
              task.emptyAt = undefined;
              continue;
            }
            if (empty) {
              if (task.emptyAt === undefined) {
                task.emptyAt = tick;
                continue;
              }
              // Repair with the same seed and plan. Clear stale progress before the first write.
              if (remaining !== blockBudget) break;
              if (complete) flag(x, z, false);
              world.setDynamicProperty(progress, undefined);
            } else if (complete) {
              verified.set(key, tick + 100);
              queue.delete(key);
              continue;
            } else {
              if (Number(saved[0]) !== signature)
                throw Error("Incomplete chunk belongs to another terrain version");
              task.cursor = Number(saved[1] ?? 0);
            }
          }
          task.gen = terrain.plan(x, z);
          for (let i = 0; i < task.cursor; i++) task.gen.next();
        }
        while (left > 0 && remaining > 0) {
          const next = task.pending
            ? { done: false as const, value: task.pending }
            : task.gen.next();
          if (next.done) {
            // Never publish completion when the entire write has disappeared.
            const empty = emptyChunk(api, d, x, z);
            if (empty !== false) {
              world.setDynamicProperty(progress, signature + ":" + task.cursor);
              queue.delete(key);
              break;
            }
            flag(x, z, true);
            verified.set(key, tick + 100);
            world.setDynamicProperty(progress, undefined);
            queue.delete(key);
            break;
          }
          const blocks = cost(next.value);
          if (blocks > remaining) {
            task.pending = next.value;
            remaining = 0;
            break;
          }
          write(d, next.value);
          task.pending = undefined;
          remaining -= blocks;
          task.cursor++;
          left--;
        }
        if (task.cursor && queue.has(key))
          world.setDynamicProperty(progress, signature + ":" + task.cursor);
      } catch (e) {
        if (task.cursor) world.setDynamicProperty(progress, signature + ":" + task.cursor);
        queue.delete(key);
        throw e;
      }
    }
  }
  return {
    id,
    def,
    step,
    ready: (r: number) => {
      for (let x = -r; x <= r; x++)
        for (let z = -r; z <= r; z++) if (!verified.has(x + ":" + z)) return false;
      return true;
    },
    invalidateSpawn: (r: number) => {
      for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) verified.delete(x + ":" + z);
    },
    spawn: (r: number) => {
      for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) request(x, z, -4 + x * x + z * z);
    },
  };
}
