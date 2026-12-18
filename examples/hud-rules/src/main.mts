import { defineMod } from "@dec-development/rimeweave";
import { expedition } from "../../hud/src/overlay.mts";
export default defineMod(({ every }) => {
  every(20, (player) =>
    player.showHud(expedition, { energy: 72, status: "Expedition", warning: false }),
  );
});
