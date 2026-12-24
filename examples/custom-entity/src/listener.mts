import { defineEntity } from "@dec-development/rimeweave/entity";
import { world } from "@dec-development/rimeweave/runtime";

export const listener = defineEntity({
  id: "listener",
  health: 30,
  size: { width: 0.8, height: 0.9 },
  appearance: { model: "pig" },
  client: { texture: "textures/entity/frostling", geometry: "geometry.frostling" },
  on: {
    interact(entity) {
      world.sendMessage(`${entity.id} 收到了交互事件。`);
    },
    hurt(entity) {
      world.sendMessage(`${entity.id} 收到了受伤事件。`);
    },
  },
});
