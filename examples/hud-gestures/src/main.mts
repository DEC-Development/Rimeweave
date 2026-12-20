import { defineMod } from "@dec-development/rimeweave";
import { lock } from "./lock.mts";

export default defineMod(({ firstSeen, onItemUseOnBlock }) => {
  firstSeen(player => player.message("手持海晶碎片，对着方块使用即可打开星轨。"));

  onItemUseOnBlock("minecraft:prismarine_shard", player => {
    player.openScreen(lock);
  });
});
