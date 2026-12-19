import { events, system, world } from "@dec-development/rimeweave/runtime";

// Track server starts once the native world is ready.
const ready = events.system.tick.subscribe(() => {
  world.data.set("starts", (world.data.get<number>("starts") ?? 0) + 1);
  ready();
});

events.player.join.subscribe(({ player }) => {
  const online = world.getPlayer(player.id);
  if (!online) return;
  const visits = (online.data.get<number>("visits") ?? 0) + 1;
  online.data.set("visits", visits);
  online.sendMessage("Welcome back! Visit #" + visits);
});

// Protect a block on the native server's cancellable event.
events.block.break.before.subscribe((event) => {
  if (event.block.typeId === "minecraft:diamond_block") event.cancel();
});

system.runInterval(() => {
  for (const player of world.getPlayers()) {
    player.sendMessage("Server players: " + world.getPlayers().length);
  }
}, 1200);
