import { defineEntities, defineEntity } from "@dec-development/rimeweave/entity";
import { world } from "@dec-development/rimeweave/runtime";

export default defineEntities(
  defineEntity({
    id: "listener",
    health: 30,
    size: { width: 0.8, height: 0.9 },
    java: { model: "pig" },
    client: { texture: "textures/entity/frostling", geometry: "geometry.frostling" },
    events: {
      hello: {
        run(entity) {
          world.sendMessage(`${entity.id} 收到了交互事件。`);
        },
      },
      hurt: {
        run(entity) {
          world.sendMessage(`${entity.id} 收到了受伤事件。`);
        },
      },
    },
    triggers: { interact: "hello", hurt: "hurt" },
  }),
);
