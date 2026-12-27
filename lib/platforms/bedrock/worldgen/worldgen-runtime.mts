import type { WorldDefinition } from "../../../../sdk/worldgen.mts";
import { portals } from "./portals.mts";
import { scheduler } from "./scheduler.mts";

export { settle } from "./residents.mts";

type Native = typeof import("@minecraft/server");

export function install(api: Native, ns: string, worlds: WorldDefinition[], register: boolean) {
  const { system, world } = api;
  const jobs = worlds.map((w) => scheduler(api, ns, w));
  const portal = portals(api, ns, jobs);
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
          portal.command(sourceEntity.id, job);
          return { status: api.CustomCommandStatus.Success };
        },
      );
    }
  });
  system.runInterval(() => {
    const players = world.getAllPlayers(),
      tick = system.currentTick;
    for (const job of jobs)
      try {
        job.step(players, tick);
      } catch (e) {
        console.warn("[WorldGen] " + job.id + " " + e);
      }
    portal.step(players, tick);
  }, 1);
}
