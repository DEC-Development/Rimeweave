import { system, world } from "@dec-development/rimeweave/runtime";
import "./entities.mts";

const greeted = new Set<string>();
system.runInterval(() => {
  for (const player of world.getPlayers())
    if (!greeted.has(player.id)) {
      greeted.add(player.id);
      player.sendMessage(
        "用 /summon custom_entity:frostling ~ ~ ~ 创建霜灵，观察游荡，交互或攻击它触发 TS 回调。",
      );
    }
}, 20);
