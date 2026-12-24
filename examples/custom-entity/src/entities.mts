import { defineEntity, ai } from "@dec-development/rimeweave/entity";
import { world } from "@dec-development/rimeweave/runtime";

export const frostling = defineEntity({
  id: "frostling",
  health: 20,
  size: { width: 0.8, height: 0.9 },
  movement: 0.2,
  appearance: { model: "pig" },
  client: { texture: "textures/entity/frostling", geometry: "geometry.frostling" },
  actions: {
    idle: {
      behaviors: [
        ai.float(0),
        ai.wander(4, { speedMultiplier: 0.8 }),
        ai.lookAtPlayer(4),
        ai.randomLook(5),
      ],
    },
    startled: {
      movement: 0.4,
      duration: 60,
      behaviors: [ai.float(0), ai.panic(1, { speedMultiplier: 1.5 }), ai.wander(4)],
      onEnter(entity) {
        world.sendMessage(`霜灵 ${entity.id} 进入受惊状态。`);
      },
    },
  },
  on: {
    hurt(entity) {
      world.sendMessage(`受伤触发器执行了 TS 回调：${entity.typeId}`);
      return "startled";
    },
    interact() {
      world.sendMessage("霜灵回应了你的交互。");
    },
    change(entity, previous, current) {
      const changes = (entity.data.get<number>("changes") ?? 0) + 1;
      entity.data.set("changes", changes);
      world.sendMessage(`${entity.id}: ${previous} → ${current}，第 ${changes} 次观察到切换。`);
    },
  },
});
