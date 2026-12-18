import { system, world } from "@dec-development/rimeweave/runtime";

let count = 0;
system.runInterval(() => {
  count++;
  for (const player of world.getPlayers()) player.sendMessage(`hello ${player.name} ${count}`);
  if (count === 2) {
    world.sendMessage("done");
    world.getPlayers()[0].runCommand("say hello");
  }
}, 2);
