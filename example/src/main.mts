import { defineMod } from "@dec-development/rimeweave";

export default defineMod(({ firstSeen, every }) => {
  firstSeen((player) => {
    player.message("初雪已至，欢迎来到冬之纪行诗。");
    player.give("minecraft:snowball", 3);
    player.tag("welcome");
  });

  every(100, (player) => {
    player.whenTagged("welcome", (p) => {
      p.message("试着扔出一颗雪球吧！");
      p.tag("welcome", false);
    });
  });
});
