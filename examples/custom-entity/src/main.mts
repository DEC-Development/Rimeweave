import "./listener.mts";
import "./goals.mts";
import { system, world } from "@dec-development/rimeweave/runtime";
import "./entities.mts";

const greeted = new Set<string>();
system.runInterval(() => {
  for (const player of world.getPlayers())
    if (!greeted.has(player.id)) {
      greeted.add(player.id);
      player.sendMessage(
        "用 /summon custom_entity:frostling ~ ~ ~ 创建霜灵，观察受惊动作。也可召唤 custom_entity:listener、custom_entity:scout 或 custom_entity:mount。",
      );
    }
}, 20);
