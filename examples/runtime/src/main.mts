import { system, world } from "@dec-development/rimeweave/runtime";

let ticks = 0;
system.runInterval(() => {
  ticks += 100;
  for (const player of world.getPlayers()) {
    player.sendMessage(`${player.name}，脚本已经运行 ${ticks} tick。`);
  }
}, 100);
