import { events, world } from "@dec-development/rimeweave/runtime";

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
