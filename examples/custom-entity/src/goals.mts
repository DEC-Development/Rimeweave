import { ai, defineEntity } from "@dec-development/rimeweave/entity";
import { vec, world } from "@dec-development/rimeweave/runtime";

const appearance = {
  appearance: { model: "pig" as const },
  client: { texture: "textures/entity/frostling", geometry: "geometry.frostling" },
};

// The custom goal owns its state independently for every loaded scout.
export const scout = defineEntity({
  ...appearance,
  id: "scout",
  health: 30,
  size: { width: 0.8, height: 0.9 },
  movement: 0.24,
  behaviors: [
    ai.custom(1, {
      id: "approach",
      controls: ["move"],
      create(entity) {
        let target: ReturnType<typeof world.getPlayers>[number] | undefined,
          elapsed = 0;
        return {
          canStart() {
            target = world
              .getPlayers()
              .find(
                (player) =>
                  player.dimension.id === entity.dimension.id &&
                  vec.distance(player.position, entity.position) > 2 &&
                  vec.distance(player.position, entity.position) < 10,
              );
            return !!target;
          },
          canContinue() {
            return (
              !!target &&
              target.isAlive &&
              elapsed < 20 &&
              vec.distance(target.position, entity.position) > 2
            );
          },
          onStart() {
            elapsed = 0;
            entity.data.set("goal_started", true);
          },
          onTick() {
            if (!target) return;
            elapsed++;
            const direction = vec.normalize(vec.subtract(target.position, entity.position));
            entity.velocity = vec.of(direction.x * 0.18, entity.velocity.y, direction.z * 0.18);
            entity.data.set("goal_ticks", elapsed);
          },
          onStop() {
            const v = entity.velocity;
            entity.velocity = vec.of(0, v.y, 0);
            target = undefined;
          },
        };
      },
    }),
    ai.wander(4),
    ai.lookAtPlayer(5),
  ],
});

export const mount = defineEntity({
  ...appearance,
  id: "mount",
  health: 40,
  size: { width: 0.9, height: 1.1 },
  movement: 0.3,
  rideable: { seat: [0, 0.95, 0] },
  behaviors: [ai.wander(4)],
});
