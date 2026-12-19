import "./machines.mts";
import "./control-block.mts";
import { defineBlock } from "@dec-development/rimeweave/block";
import { world } from "@dec-development/rimeweave/runtime";
import { defineMultiblock } from "@dec-development/rimeweave/multiblock";

const gate = defineMultiblock([
  { offset: [0, 0, 0], typeId: "winter_machinery:beacon" },
  { offset: [2, 0, 0], typeId: "winter_machinery:beacon" },
  { offset: [1, -1, 0], typeId: "minecraft:packed_ice" },
]);

export const beacon = defineBlock({
  id: "beacon",
  displayName: "Pulsing Frost Beacon",
  texture: "textures/block/frost",
  data: { manual: false, opened: false },
  render(self) {
    if (!self.data.opened)
      return {
        model: { geometry: "models/block/closed.geo.json" },
        collision: { from: [2, 0, 2], to: [14, 4, 14] },
        selection: { from: [2, 0, 2], to: [14, 4, 14] },
      };
    return {
      model: { geometry: "models/block/open.geo.json" },
      light: 12,
      collision: { from: [2, 0, 2], to: [14, 14, 14] },
      selection: { from: [2, 0, 2], to: [14, 14, 14] },
    };
  },
  onTick(self) {
    self.data.opened = self.data.manual || self.redstonePower > 0;
  },
  onInteract(self) {
    if (gate.find(self.dimension, self.position)) world.sendMessage("Frost gate assembled!");
    self.data.manual = !self.data.manual;
    self.data.opened = self.data.manual || self.redstonePower > 0;
  },
});
