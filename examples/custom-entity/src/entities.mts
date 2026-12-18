import { defineEntities, defineEntity } from "@dec-development/rimeweave/entity";
import { world } from "@dec-development/rimeweave/runtime";

export default defineEntities(
  defineEntity({
    id: "frostling",
    health: 20,
    size: { width: 0.8, height: 0.9 },
    movement: 0.2,
    java: { model: "pig", texture: "custom_entity:textures/entity/frostling.png" },
    client: { texture: "textures/entity/frostling", geometry: "geometry.frostling" },
    stateMachine: {
      initial: "idle",
      states: {
        idle: {
          movement: 0,
          behaviors: [{ kind: "lookAtPlayer", priority: 1 }],
          after: { ticks: 60, event: "wander" },
        },
        walking: {
          behaviors: [{ kind: "wander", priority: 1 }],
          after: { ticks: 100, event: "rest" },
        },
        startled: {
          movement: 0.4,
          behaviors: [{ kind: "wander", priority: 1 }],
          after: { ticks: 60, event: "rest" },
          onEnter(entity) {
            world.sendMessage(`霜灵 ${entity.id} 进入受惊状态。`);
          },
        },
      },
    },
    events: {
      wander: { from: ["idle"], to: "walking" },
      rest: { to: "idle" },
      startle: {
        to: "startled",
        run(entity) {
          world.sendMessage(`受伤触发器执行了 TS 回调：${entity.typeId}`);
        },
      },
      greet: {
        run() {
          world.sendMessage("霜灵回应了你的交互。");
        },
      },
    },
    triggers: { hurt: "startle", interact: "greet" },
    controller(entity) {
      // This closure is private to one loaded instance; there is no manual entity pool.
      let observedChanges = 0;
      return {
        onStateChange(previous, current) {
          observedChanges++;
          world.sendMessage(
            `${entity.id}: ${previous} → ${current}，第 ${observedChanges} 次观察到切换。`,
          );
        },
      };
    },
  }),
);
