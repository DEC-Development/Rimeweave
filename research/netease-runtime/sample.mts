import { system, world } from "./runtime.mts";
let counter = 0;
system.runInterval(() => {
  counter++;
  for (const player of world.getPlayers()) {
    player.sendMessage(`hello ${player.name} ${counter}`);
  }
  if (counter === 2) world.sendMessage("round complete");
}, 2);
