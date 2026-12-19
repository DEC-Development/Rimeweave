import "./player-animation.mts";
import "./guards.mts";
import { defineEntity, motion } from "@dec-development/rimeweave/entity";

// Interact to swing. The chime follows the cube at the actual strike frame.
export const trainingGuard = defineEntity({
  id: "training_guard",
  health: 40,
  size: { width: 1, height: 1.8 },
  client: {
    geometry: "geometry.winter_sentinel",
    texture: "textures/entity/sentinel",
    hitboxes: ["body", "arm", "head"],
    clips: {
      swing: motion.clip(20, motion.rotate("arm",
        motion.at(0, 0, 0, 0),
        motion.at(10, -90, 0, 0),
        motion.at(20, 0, 0, 0),
      )),
    },
  },
  actions: {
    swing: {
      duration: 21,
      play: "swing",
      timeline: [{
        tick: 10,
        run(self) {
          const arm = self.model?.bone("arm")?.cubes[0];
          if (arm) self.dimension.playSound(
            { java: "minecraft:block.note_block.chime", bedrock: "note.chime" }, arm.center,
          );
        },
      }],
    },
  },
  on: { interact: "swing" },
});
