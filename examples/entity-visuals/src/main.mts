import "./player-animation.mts";
import "./guards.mts";
import { defineEntity, motion } from "@dec-development/rimeweave/entity";
import { model } from "./frost.mts";
import { frostPulse } from "./particles.mts";

const chime = { java: "minecraft:block.note_block.chime", bedrock: "note.chime" };

// 手臂抬起时，手腕向前转杖。两段旋转共同决定晶体的位置。
const swing = motion.clip(
  20,
  motion.rotate(
    "arm",
    motion.at(0, 0, 0, 0),
    motion.smooth(4, 12, 0, 0),
    motion.smooth(10, -90, 0, 0),
    motion.smooth(20, 0, 0, 0),
  ),
  motion.rotate(
    "staff",
    motion.at(0, 0, 0, 0),
    motion.smooth(4, -24, 0, 0),
    motion.smooth(10, 145, 0, 0),
    motion.smooth(20, 0, 0, 0),
  ),
);

export const trainingGuard = defineEntity({
  id: "training_guard",
  health: 40,
  size: { width: 1, height: 1.8 },
  client: {
    geometry: model.geometry,
    texture: "textures/entity/training",
    locators: model.locators,
    hitboxes: ["body", "arm", "head", "staff", "crystal", "shield"],
    clips: { swing },
  },
  actions: {
    swing: {
      duration: 21,
      play: "swing",
      timeline: [
        {
          tick: 10,
          effect: { particle: frostPulse.id, locator: "staff_tip" },
          run(self) {
            const tip = self.model?.locator("staff_tip");
            if (tip) self.dimension.playSound(chime, tip);
          },
        },
      ],
    },
  },
  on: { interact: "swing" },
});
