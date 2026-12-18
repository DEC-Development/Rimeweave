import { hud, system, world } from "@dec-development/rimeweave/runtime";
import { expedition } from "./overlay.mts";

let energy = 100;
const shown = new Set<string>();
system.runInterval(() => {
  energy = energy <= 0 ? 100 : energy - 2;
  const players = world.getPlayers();
  const online = new Set(players.map((p) => p.id));
  for (const id of shown) if (!online.has(id)) shown.delete(id);
  for (const player of players) {
    const state = {
      energy,
      status:
        player.name.length <= 16 && !/[\x00-\x1f\x7f§\ud800-\udfff]/.test(player.name)
          ? player.name
          : "Exploring",
      warning: energy < 25,
    };
    if (shown.has(player.id)) hud.update(player, expedition, state);
    else {
      hud.show(player, expedition, state);
      shown.add(player.id);
    }
  }
}, 20);
