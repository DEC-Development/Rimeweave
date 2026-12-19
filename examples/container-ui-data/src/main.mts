import { defineMod } from "@dec-development/rimeweave";
import { defineBlock } from "@dec-development/rimeweave/block";
import { storageScreen } from "../../container-ui/src/screen.mts";

export const storage = defineBlock({
  id: "expedition_cache",
  displayName: "Expedition Cache",
  texture: "textures/block/cache",
  container: { rows: 3, title: "Expedition Cache", screen: storageScreen },
});
export default defineMod(({ firstSeen }) => {
  firstSeen((player) => player.message("Expedition Cache: place and open the container."));
});
