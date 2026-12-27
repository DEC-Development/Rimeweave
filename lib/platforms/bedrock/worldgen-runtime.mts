import {
  createGenerator,
  type WorldDefinition,
  type Placement,
  type Write,
  type Point,
} from "../../../sdk/worldgen.mts";
import { seedKey } from "../../../sdk/worldgen/terrain.mts";

import type { Dimension, Player, Vector3 as Pos } from "@minecraft/server";
type Native = typeof import("@minecraft/server");
const pos = ([x, y, z]: Point) => ({ x, y, z });
function frame(d: Dimension, p: Pos, id: string) {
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
          if (!b || !(i === 0 || i === 3 || j === 0 || j === 4 ? b.typeId === id : b.isAir)) {
            valid = false;
            break;
          }
        }
      if (valid) return true;
    }
  return false;
}
function landing(d: Dimension, from: Pos): Pos {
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
type Task = {
  x: number;
  z: number;
  priority: number;
  gen?: Generator<Write>;
  cursor: number;
  pending?: Write;
  emptyAt?: number;
};
const blockBudget = 4096;
function cost(op: Write) {
  // A structure is atomic. Reserve a whole tick for it, even for a small template.
  if (op.kind === "structure") return blockBudget;
  if (op.kind === "points") return op.points.length;
  return (op.to[0] - op.from[0] + 1) * (op.to[1] - op.from[1] + 1) * (op.to[2] - op.from[2] + 1);
}
function emptyChunk(api: Native, d: Dimension, x: number, z: number) {
  const { min, max } = d.heightRange;
  // A missing sample alone could be a player's mine. Refuse to scan unloaded space.
  const sample = d.getBlock({ x: x * 16 + 8, y: 1, z: z * 16 + 8 });
  if (!sample) return undefined;
  if (!sample.isAir) return false;
  for (let y = min; y < max; y += 64) {
    const volume = new api.BlockVolume(
      { x: x * 16, y, z: z * 16 },
      { x: x * 16 + 15, y: Math.min(max, y + 64) - 1, z: z * 16 + 15 },
    );
    if (d.containsBlock(volume, { excludeTypes: ["minecraft:air"] }, false)) return false;
  }
  return true;
}
/** Assign each resident a persistent bit, independent of the terrain recovery cursor. */
export function settle(d: Dimension, world: Native["world"], key: string, site: Placement) {
  const residents = site.residents ?? [];
  let mask = Number(world.getDynamicProperty(key) ?? 0);
  for (const [i, resident] of residents.entries()) {
    if (mask & (1 << i)) continue;
    let [x, y, z] = resident.at;
    for (let j = 0; j < site.turns; j++) [x, z] = [-z, x];
    x += site.x;
    y += site.y;
    z += site.z;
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
function scheduler(api: Native, ns: string, def: WorldDefinition) {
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
  const queue = new Map<string, Task>();
  // A persisted completion bit is only a hint until the chunk has been read back.
  const verified = new Map<string, number>();
  let terrain: ReturnType<typeof createGenerator> | undefined;
  const regions = new Map<string, string>();
  const chunk = (x: number, z: number) => ({ x: x * 16 + 8, y: 1, z: z * 16 + 8 });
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
  function request(x: number, z: number, priority: number) {
    const key = x + ":" + z;
    const task = queue.get(key);
    if (task) task.priority = Math.min(task.priority, priority);
    else if (!verified.has(key)) queue.set(key, { x, z, priority, cursor: 0 });
  }
  function write(d: Dimension, op: Write) {
    if (op.kind === "structure")
      world.structureManager.place(op.name.includes(":") ? op.name : id + "/" + op.name, d, pos(op.at), { includeEntities: false });
    else
      d.fillBlocks(
        op.kind === "fill"
          ? new api.BlockVolume(pos(op.from), pos(op.to))
          : new api.ListBlockVolume(op.points.map(pos)),
        op.block,
      );
  }
  const populated = def.structures.some((s) => s.residents?.length);
  function populate(players: Player[]) {
    if (!terrain || !populated) return;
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
        let ready = true;
        for (let x = cx - 1; x <= cx + 1; x++)
          for (let z = cz - 1; z <= cz + 1; z++)
            if (!flag(x, z) || !d.isChunkLoaded(chunk(x, z))) ready = false;
        if (ready && verified.has(cx + ":" + cz)) settle(d, world, key, site);
      }
    }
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
        populate(players);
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
export function install(api: Native, ns: string, worlds: WorldDefinition[], register: boolean) {
  const { system, world } = api;
  const jobs = worlds.map((w) => scheduler(api, ns, w));
  system.beforeEvents.startup.subscribe((e) => {
    for (const job of jobs) {
      if (register) e.dimensionRegistry.registerCustomDimension(job.id);
      const name = job.def.portal?.command;
      if (!name) continue;
      e.customCommandRegistry.registerCommand(
        {
          name,
          description: "往返主世界与 " + job.id,
          permissionLevel: api.CommandPermissionLevel.Any,
          cheatsRequired: false,
        },
        ({ sourceEntity }) => {
          if (sourceEntity?.typeId !== "minecraft:player")
            return { status: api.CustomCommandStatus.Failure, message: "请由玩家执行。" };
          const pid = sourceEntity.id;
          system.run(() => {
            const player = world.getAllPlayers().find((p) => p.id === pid);
            if (!player) return;
            if (waiting.has(pid)) return player.sendMessage("传送准备中，请稍候。");
            if (player.dimension.id !== job.id && player.dimension.id !== "minecraft:overworld")
              return player.sendMessage("请在主世界或目标维度使用。");
            const p = player.location;
            player.sendMessage("正在准备传送…");
            begin(
              player,
              job,
              { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) },
              true,
            );
          });
          return { status: api.CustomCommandStatus.Success };
        },
      );
    }
  });
  const returns = new Map<string, Pos>();
  const waiting = new Set<string>(),
    cooldown = new Map<string, number>();
  let serial = 0;
  function begin(player: Player, job: (typeof jobs)[number], feet: Pos, command: boolean) {
    const pid = player.id;
    waiting.add(pid);
    travel(player, job, feet, command)
      .catch((e) => {
        console.warn("[Portal] " + e);
        if (world.getAllPlayers().some((p) => p.id === pid)) player.sendMessage("传送失败 " + e);
      })
      .finally(() => {
        waiting.delete(pid);
        cooldown.set(pid, system.currentTick + job.def.portal!.cooldown);
      });
  }
  async function travel(player: Player, job: (typeof jobs)[number], feet: Pos, command: boolean) {
    const gate = job.def.portal!,
      origin = player.dimension,
      back = origin.id === job.id;
    const link = "rw_return_" + job.def.id;
    const direct = "rw_direct_" + job.def.id;
    const directReturn = back && player.getDynamicProperty(direct) === true;
    const saved = player.getDynamicProperty(link) as Pos | undefined;
    const departure = command && !back ? landing(origin, feet) : feet;
    if (back && !saved) throw Error("No linked entrance");
    const at = back ? saved! : { x: 8, y: job.def.terrain.sea + 7, z: 7 };
    const dest = world.getDimension(back ? "overworld" : job.id);
    const name = ns + "_gate_" + ++serial;
    const manager = world.tickingAreaManager;
    const r = !back && manager.maxChunkCount - manager.chunkCount >= 9 ? 1 : 0;
    await manager.createTickingArea(name, {
      dimension: dest,
      from: { x: back ? at.x - 3 : -16 * r, y: at.y - 1, z: back ? at.z - 3 : -16 * r },
      to: { x: back ? at.x + 3 : 15 + 16 * r, y: at.y + 4, z: back ? at.z + 3 : 15 + 16 * r },
    });
    try {
      if (!back) {
        job.invalidateSpawn(r);
        const start = system.currentTick;
        while (!job.ready(r)) {
          if (
            system.currentTick - start >
            Math.max(300, Math.ceil(1500 / job.def.terrain.writesPerTick))
          )
            throw Error("Terrain generation timed out");
          job.spawn(r);
          await new Promise<void>((resolve) => api.system.runTimeout(resolve, 1));
        }
      }
      const now = player.location;
      if (
        player.dimension.id !== origin.id ||
        (!command &&
          (Math.floor(now.x) !== feet.x ||
            Math.floor(now.y) !== feet.y ||
            Math.floor(now.z) !== feet.z ||
            !frame(origin, feet, gate.frame)))
      )
        return;
      if (directReturn) {
        const safe = landing(dest, at);
        if (
          !player.tryTeleport(
            { x: safe.x + 0.5, y: safe.y, z: safe.z + 0.5 },
            { dimension: dest, checkForBlocks: true },
          )
        )
          throw Error("返回点被挡住了。");
        returns.set(player.id, safe);
        return;
      }
      const floor = dest.getBlock({ ...at, y: at.y - 1 });
      if (
        !floor ||
        floor.isLiquid ||
        floor.typeId !== (back ? gate.frame : job.def.terrain.rock) ||
        !dest.getBlock(at)?.isAir ||
        !dest.getBlock({ ...at, y: at.y + 1 })?.isAir ||
        (back && !frame(dest, at, gate.frame))
      )
        throw Error("Destination obstructed or gate broken");
      if (!back) {
        player.setDynamicProperty(link, departure);
        player.setDynamicProperty(direct, command ? true : undefined);
      }
      player.teleport({ x: at.x + 0.5, y: at.y, z: at.z + 0.5 }, { dimension: dest });
      if (back) returns.set(player.id, at);
    } finally {
      manager.removeTickingArea(name);
    }
  }
  system.runInterval(() => {
    const players = world.getAllPlayers(),
      tick = system.currentTick;
    for (const job of jobs)
      try {
        job.step(players, tick);
      } catch (e) {
        console.warn("[WorldGen] " + job.id + " " + e);
      }
    if (tick % 4 !== 0) return;
    for (const pid of returns.keys()) if (!players.some((p) => p.id === pid)) returns.delete(pid);
    for (const [id, end] of cooldown) if (tick >= end) cooldown.delete(id);
    for (const player of players) {
      const last = returns.get(player.id);
      if (last) {
        const p = player.location;
        if (
          player.dimension.id === "minecraft:overworld" &&
          Math.floor(p.x) === last.x &&
          Math.floor(p.y) === last.y &&
          Math.floor(p.z) === last.z
        )
          continue;
        returns.delete(player.id);
      }
      if (waiting.has(player.id) || cooldown.has(player.id)) continue;
      const held = player
        .getComponent("minecraft:equippable")
        ?.getEquipment(api.EquipmentSlot.Mainhand)?.typeId;
      if (!held) continue;
      for (const job of jobs) {
        const gate = job.def.portal,
          origin = player.dimension;
        if (
          !gate ||
          held !== gate.key ||
          !(origin.id === "minecraft:overworld" || origin.id === job.id)
        )
          continue;
        const p = player.location,
          feet = { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) };
        try {
          if (!origin.isChunkLoaded(feet) || !frame(origin, feet, gate.frame)) continue;
        } catch {
          continue;
        }
        begin(player, job, feet, false);
        break;
      }
    }
  }, 1);
}
