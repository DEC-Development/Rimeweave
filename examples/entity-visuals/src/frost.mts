import {
  motion,
  surface,
  type EntityAction,
  type ActionModel,
  type EntityRenderLayer,
} from "@dec-development/rimeweave/entity";
import type { Entity } from "@dec-development/rimeweave/runtime";
import { castRadius, frostAura, frostPulse, frostWave } from "./particles.mts";
import { report, trainingGuardId } from "./guide.mts";

// 一步 16 刻，左右脚相差半个周期。目标相对髋部，单位为模型像素。
const stride = 2 / 0.8;
const walk = motion.loop(
  motion.clip(
    16,
    motion.move("left_leg", 0, -0.6, 0),
    motion.move("right_leg", 0, -0.6, 0),
    motion.ik("left_leg", "left_shin", "left_foot", {
      forward: (self) => -3 * Math.cos(self.elapsed * stride * Math.PI),
      down: (self) => 8.4 - 2 * Math.max(0, Math.sin(self.elapsed * stride * Math.PI)),
      keepLevel: true,
    }),
    motion.ik("right_leg", "right_shin", "right_foot", {
      forward: (self) => 3 * Math.cos(self.elapsed * stride * Math.PI),
      down: (self) => 8.4 - 2 * Math.max(0, -Math.sin(self.elapsed * stride * Math.PI)),
      keepLevel: true,
    }),
    motion.move("body", 0, (self) => -0.6 + 0.4 * Math.sin(self.elapsed * stride * Math.PI) ** 2, 0),
    motion.rotate("body", 2, (self) => -7 * Math.cos(self.elapsed * stride * Math.PI), 0),
    motion.rotate("arm", (self) => -12 * Math.cos(self.elapsed * stride * Math.PI), 0, 0),
    motion.rotate("other_arm", (self) => 12 * Math.cos(self.elapsed * stride * Math.PI), 0, 0),
    motion.rotate("staff", (self) => 15 * Math.cos(self.elapsed * stride * Math.PI), 0, 0),
    motion.rotate("mantle", (self) => 13 + 9 * Math.sin(self.elapsed * stride * Math.PI) ** 2, 0, 0),
  ),
);

export const model = {
  geometry: "geometry.winter_sentinel",
  texture: "textures/entity/sentinel",
  spawnEgg: { base: "#397EAF", spots: "#B8FFFF" },
  animations: {
    cast: "animation.winter_sentinel.cast",
    ward: "animation.winter_sentinel.ward",
    windup: "animation.winter_sentinel.windup",
    recover: "animation.winter_sentinel.recover",
    stagger: "animation.winter_sentinel.stagger",
    enrage: "animation.winter_sentinel.enrage",
    legacy: "animation.winter_sentinel.legacy",
  },
  clips: {
    walk,
    idle: motion.loop(
      motion.clip(
        40,
        motion.rotate(
          "head",
          (self) => self.lookPitch,
          (self) => self.lookYaw,
          0,
        ),
        motion.scale("core", (self) => 1 + Math.sin(self.elapsed * Math.PI) * 0.08, 1, 1),
        motion.move(
          "arm",
          motion.at(0, 0, 0, 0),
          motion.smooth(20, 0, 0.5, 0),
          motion.smooth(40, 0, 0, 0),
        ),
        motion.rotate("mantle", (self) => 7 + 3 * Math.sin(self.elapsed * Math.PI), 0, 0),
        motion.move("crystal", 0, (self) => 0.55 * Math.sin(self.elapsed * Math.PI), 0),
        motion.particleAt(20, frostPulse.id, "staff_tip"),
      ),
    ),
  },
  locomotion: {
    idle: "idle",
    walk: { clip: "walk", weight: (self) => Math.min(1, self.speed * 2) },
    blendTicks: 4,
  },
  locators: {
    staff_tip: { bone: "crystal", offset: [0, 0, 0] },
    shield_center: { bone: "shield", offset: [0, 0.5, -3.5] },
  },
  render: { material: surface.cutout() },
} satisfies ActionModel;

const glow = {
  texture: "textures/entity/sentinel_glow",
  bones: ["core", "crystal"],
  material: surface.material(
    surface.glow(),
    surface.color((self) => 0.65 + 0.25 * Math.sin(self.age * 6), 0.95, 1, 0.9),
  ),
  variants: [{ texture: "textures/entity/sentinel_glow_alt", when: (self) => self.hurt }],
} satisfies EntityRenderLayer;

export const frostCast = {
  duration: 28,
  movement: 0,
  behaviors: [],
  play: "cast",
  blendTicks: 6,
  layers: [glow],
  attachments: [
    { particle: frostAura.id, locator: "staff_tip", space: "local" },
    { particle: frostAura.id, locator: "core_center", space: "world" },
  ],
  timeline: [
    {
      tick: 10,
      effect: { particle: frostPulse.id, locator: "staff_tip" },
      run(self) {
        self.playSound({ java: "minecraft:block.note_block.chime", bedrock: "note.chime" });
      },
    },
    { tick: 14, run: releaseFrost },
    { tick: 18, effect: { particle: frostPulse.id, locator: "staff_tip" } },
  ],
} satisfies EntityAction;

const threats = new Set(["minecraft:zombie", "minecraft:skeleton", "minecraft:spider"]);
const frostTargets = new Set([...threats, trainingGuardId]);

// 巡逻时忽略练习靶，只有施法时才检查它是否在范围内。
export function visibleThreats(self: Entity) {
  return visibleTargets(self, threats);
}

function visibleTargets(self: Entity, types: ReadonlySet<string>) {
  const nearby = self.nearbyEntities(castRadius, {
    predicate: (target) => types.has(target.typeId) && target.isAlive,
  });
  if (!nearby.length) return [];

  const { dimension, eyePosition: origin } = self;
  return nearby.filter((target) => {
    const eye = target.eyePosition;
    const direction = { x: eye.x - origin.x, y: eye.y - origin.y, z: eye.z - origin.z };
    const distance = Math.hypot(direction.x, direction.y, direction.z);
    return distance === 0 || !dimension.raycastBlock(origin, direction, distance);
  });
}

// 在出手帧重新查找，已经跑出范围或躲到墙后的怪物可以避开霜爆。
function releaseFrost(self: Entity) {
  self.emit(frostWave);
  let dummies = 0;
  let hits = 0;
  for (const target of visibleTargets(self, frostTargets)) {
    if (target.typeId === trainingGuardId) {
      target.emit(frostPulse);
      target.actions?.start("swing");
      dummies++;
      continue;
    }
    if (!target.damage(4, { cause: "magic", source: self })) continue;
    hits++;
    if (target.isAlive) {
      target.addEffect("minecraft:slowness", { duration: 60, amplifier: 1 });
      target.emit(frostPulse);
    }
  }

  if (dummies || hits) report(self, `霜爆 · 命中 ${dummies} 个练习靶，击中 ${hits} 只怪物`);
  else report(self, `霜爆 · 未命中，请让铜甲站在 ${castRadius} 格内，保持视线无遮挡`);
}
