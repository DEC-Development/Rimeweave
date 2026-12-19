import { definePlayerAnimation, motion } from "@dec-development/rimeweave/entity";
import { events, world } from "@dec-development/rimeweave/runtime";

export const salute = definePlayerAnimation(
  "salute",
  motion.clip(
    24,
    motion.rotate(
      "rightArm",
      motion.at(0, 0, 0, 0),
      motion.smooth(8, -80, 0, 0),
      motion.at(18, -80, 0, 0),
      motion.smooth(24, 0, 0, 0),
    ),
    motion.rotate("head", (state) => state.lookPitch * 0.2, 0, 0),
  ),
);

const sneaking = new Set<string>();
events.system.tick.subscribe(() => {
  const players = world.getPlayers();
  for (const player of players) {
    if (player.movement.sneaking) {
      if (!sneaking.has(player.id)) {
        sneaking.add(player.id);
        player.playAnimation(salute);
      }
    } else sneaking.delete(player.id);
  }
  for (const id of sneaking) if (!players.some((player) => player.id === id)) sneaking.delete(id);
});
