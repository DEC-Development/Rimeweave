import { definePlayerAnimation, motion } from "@dec-development/rimeweave/entity";

export const guard = definePlayerAnimation("guard", motion.clip(
  9,
  motion.rotate("rightArm",
    motion.at(0, -35, 0, 0), motion.at(1, -80, -34, -42),
    motion.at(7, -80, -34, -42), motion.at(9, 0, 0, 0)),
  motion.rotate("leftArm",
    motion.at(0, 0, 0, 0), motion.at(1, -64, 28, 24),
    motion.at(7, -64, 28, 24), motion.at(9, 0, 0, 0)),
));

export const deflect = definePlayerAnimation("deflect", motion.clip(
  12,
  motion.rotate("rightArm",
    motion.at(0, -80, -34, -42), motion.at(3, -80, -34, -42),
    motion.at(5, -109, 14, -18), motion.smooth(12, 0, 0, 0)),
  motion.rotate("leftArm",
    motion.at(0, -64, 28, 24), motion.at(3, -64, 28, 24),
    motion.at(6, -28, 12, 14), motion.smooth(12, 0, 0, 0)),
  motion.rotate("body",
    motion.at(0, 0, 0, 0), motion.at(2, -6, -9, 0),
    motion.at(6, 5, 13, 0), motion.smooth(12, 0, 0, 0)),
));
