import type { Player, Vector3 as Pos } from "@minecraft/server";
import { frame, landing } from "./gate.mts";
import type { scheduler } from "./scheduler.mts";

type Native = typeof import("@minecraft/server");
type Job = ReturnType<typeof scheduler>;

export function portals(api: Native, ns: string, jobs: Job[]) {
  const { system, world } = api;
  const returns = new Map<string, Pos>();
  const waiting = new Set<string>(),
    cooldown = new Map<string, number>();
  let serial = 0;

  function command(pid: string, job: Job) {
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
  }

  function begin(player: Player, job: Job, feet: Pos, command: boolean) {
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

  async function travel(player: Player, job: Job, feet: Pos, command: boolean) {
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
      if (player.dimension.id !== origin.id) return;
      if (!command) {
        // Allow walking through the veil while the destination chunks are loading.
        const moved = Math.max(Math.abs(Math.floor(now.x) - feet.x), Math.abs(Math.floor(now.y) - feet.y),
          Math.abs(Math.floor(now.z) - feet.z));
        if (moved > (gate.surface ? 5 : 0) || !frame(origin, feet, gate.frame, gate.surface)) return;
      }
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
        (back ? !frame(dest, at, gate.frame, gate.surface) :
          !dest.getBlock(at)?.isAir || !dest.getBlock({ ...at, y: at.y + 1 })?.isAir)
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

  function step(players: Player[], tick: number) {
    if (tick % 4 !== 0) return;
    for (const pid of returns.keys()) if (!players.some((p) => p.id === pid)) returns.delete(pid);
    for (const [id, end] of cooldown) if (tick >= end) cooldown.delete(id);
    for (const player of players) {
      const last = returns.get(player.id);
      if (last) {
        const p = player.location;
        if (player.dimension.id === "minecraft:overworld" && Math.floor(p.y) === last.y) {
          const dx = Math.abs(Math.floor(p.x) - last.x), dz = Math.abs(Math.floor(p.z) - last.z);
          if (dx + dz === 0 || (dx + dz === 1 && jobs.some(job => job.def.portal?.surface &&
            player.dimension.getBlock(p)?.typeId === job.def.portal.surface))) continue;
        }
        returns.delete(player.id);
      }
      if (waiting.has(player.id) || cooldown.has(player.id)) continue;
      const held = player
        .getComponent("minecraft:equippable")
        ?.getEquipment(api.EquipmentSlot.Mainhand)?.typeId;
      for (const job of jobs) {
        const gate = job.def.portal,
          origin = player.dimension;
        if (
          !gate ||
          (!gate.surface && held !== gate.key) ||
          !(origin.id === "minecraft:overworld" || origin.id === job.id)
        )
          continue;
        const p = player.location,
          feet = { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) };
        try {
          if (!origin.isChunkLoaded(feet) || (gate.surface && origin.getBlock(feet)?.typeId !== gate.surface) ||
            !frame(origin, feet, gate.frame, gate.surface)) continue;
        } catch {
          continue;
        }
        begin(player, job, feet, false);
        break;
      }
    }
  }

  return { command, step };
}
