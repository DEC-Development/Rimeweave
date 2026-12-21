import { motion, surface, type EntityClientDefinition } from "@dec-development/rimeweave/entity";
import type { Entity } from "@dec-development/rimeweave/runtime";
import type { Chassis, Turret } from "./drive.mts";

const turretYaw = surface.property("bearing", 0, [-180, 180]);
const gunPitch = surface.property("elevation", 0, [-32, 10]);
const leftWheel = surface.property("left_track", 0, [-180, 180]);
const rightWheel = surface.property("right_track", 0, [-180, 180]);
const recoil = surface.property("recoil", 0, [0, 1]);

// 模型中的炮塔是车身的子骨骼，需要抵消车身已经转过的角度。
const drive = motion.clip(
  20,
  motion.turret("turret", (self) => self.bodyYaw - turretYaw(self)),
  motion.rotate("gun", gunPitch, 0, 0),
  motion.move("barrel", 0, 0, (self) => recoil(self) * 5),
  motion.rotate("left_drive", leftWheel, 0, 0),
  motion.rotate("right_drive", rightWheel, 0, 0),
);

export const model = {
  geometry: "geometry.frostfang.tank",
  texture: "textures/entity/tank",
  properties: [turretYaw, gunPitch, leftWheel, rightWheel, recoil],
  clips: { drive: motion.loop(drive) },
} satisfies EntityClientDefinition;

export function updateModel(hull: Entity, chassis: Chassis, turret: Turret, kick: number) {
  hull.visuals.apply(
    new Map([
      [turretYaw, turret.yaw],
      [gunPitch, turret.pitch],
      [leftWheel, chassis.leftWheel],
      [rightWheel, chassis.rightWheel],
      [recoil, kick],
    ]),
  );
}
