import { defineBlock } from "@dec-development/rimeweave/block";
import { world } from "@dec-development/rimeweave/runtime";
import { storageScreen } from "./screen.mts";

export const storage = defineBlock({
  id: "expedition_cache",
  displayName: "Expedition Cache",
  texture: "textures/block/cache",
  container: { rows: 3, title: "Expedition Cache", screen: storageScreen },
  events: {
    onContainerChange({ slot, previous, current, player }) {
      const text = `Slot ${slot + 1}: ${previous?.count ?? 0} → ${current?.count ?? 0}`;
      if (player)
        world
          .getPlayers()
          .find((value) => value.id === player.id)
          ?.sendMessage(text);
      else world.sendMessage(text);
    },
  },
});
