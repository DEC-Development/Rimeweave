import { events, system, world } from "@dec-development/rimeweave/runtime";

let ticks = 0;
system.runInterval(() => {
  ticks += 100;
  for (const player of world.getPlayers()) {
    player.sendMessage(
      player.name +
        ": Level " +
        player.experience.level +
        " / Slot " +
        (player.selectedSlot + 1) +
        " / " +
        ticks +
        " ticks",
    );
    if (player.movement.sneaking) {
      const offhand = player.equipment.get("offhand");
      player.sendMessage(offhand ? `Offhand: ${offhand.typeId}` : "Offhand is empty");
    }
  }
}, 100);

events.player.join.subscribe(({ player }) => {
  world.sendMessage(`欢迎 ${player.name} 加入世界！`);
});

// 在游戏处理破坏行为前同步保护钻石块。
events.block.break.before.subscribe((event) => {
  if (event.block.typeId === "minecraft:diamond_block") event.cancel();
});

if (events.block.break.after.supported) {
  events.block.break.after.subscribe(({ player, block }) => {
    world.sendMessage(`${player.name} 破坏了 ${block.typeId}`);
  });
}

const stop = events.system.tick.subscribe(({ tick }) => {
  if (tick === 100) {
    world.sendMessage("事件示例已运行 100 tick");
    stop();
  }
});

events.entity.death.subscribe(({ entity, source }) => {
  if (!source) return;
  const killer = world.getPlayer(source.id);
  if (!killer) return;
  killer.data.set("kills", (killer.data.get<number>("kills") ?? 0) + 1);
  killer.addExperience(2);
  killer.run(
    async (self) => {
      self.actionBar("+2 experience");
      await self.waitTicks(20);
      self.actionBar("Level " + self.experience.level);
    },
    { channel: "reward", interrupt: true },
  );
});
