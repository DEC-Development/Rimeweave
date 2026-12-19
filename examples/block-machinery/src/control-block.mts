import { defineBlock } from "@dec-development/rimeweave/block";
import { defineHitboxes, spatial } from "@dec-development/rimeweave/spatial";
import { world } from "@dec-development/rimeweave/runtime";
import type { DimensionId } from "@dec-development/rimeweave/runtime";

// Both controls occupy the same block but can be targeted independently.
const controls = defineHitboxes({
  charge: spatial.box([0, 0, 0], [0.5, 1, 1]),
  discharge: spatial.box([0.5, 0, 0], [1, 1, 1]),
});

type History = readonly {
  dimension: DimensionId; x: number; y: number; z: number; action: "charge" | "discharge";
}[];

export const controlBlock = defineBlock({
  id: "frost_control",
  displayName: "Frost Control",
  texture: "textures/block/frost",
  data: { charge: 0 },
  onInteract(self, player) {
    const hit = controls.raycast({
      origin: player.eyePosition, direction: player.viewDirection, distance: 6,
    }, { position: self.position });
    if (!hit) return;
    self.data.charge = Math.max(0, Math.min(15, self.data.charge + (hit.id === "charge" ? 1 : -1)));
    const position = self.position;
    world.data.set("machinery.control_history", [
      ...(world.data.get<History>("machinery.control_history") ?? []),
      { ...position, dimension: self.dimension.id, action: hit.id },
    ].slice(-2000));
    player.sendMessage("Charge: " + self.data.charge);
  },
});
