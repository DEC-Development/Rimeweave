import { system, world } from "@dec-development/rimeweave/runtime";
import "./entities.mts";

const greeted = new Set<string>();
system.runInterval(() => {
  for (const player of world.getPlayers())
    if (!greeted.has(player.id)) {
      greeted.add(player.id);
      player.sendMessage(
        "用 /summon trigger_demo:listener ~ ~ ~ 创建实体，交互或攻击它。触发器不需要状态机或控制器。",
      );
    }
}, 20);
