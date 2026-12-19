import { expedition } from "../../hud/src/overlay.mts";
import { defineMod } from "@dec-development/rimeweave";
import { defineBlock } from "@dec-development/rimeweave/block";
import { storageScreen } from "./screen.mts";

export const storage = defineBlock({
  id: "expedition_cache",
  displayName: "Expedition Cache",
  texture: "textures/block/cache",
  container: { rows: 3, title: "Expedition Cache", screen: storageScreen },
});
export default defineMod(({ firstSeen, every }) => {
  every(20, (player) =>
    player.showHud(expedition, { energy: 72, status: "Expedition", warning: false }),
  );
  firstSeen((player) => player.message("Expedition Cache: place and open the container."));
});
