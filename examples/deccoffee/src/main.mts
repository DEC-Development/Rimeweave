import { defineMod } from "@dec-development/rimeweave";

export default defineMod(({ firstSeen }) => {
  firstSeen(player => player.message("DecCoffee  ·  欢迎来到林间咖啡馆"));
});
