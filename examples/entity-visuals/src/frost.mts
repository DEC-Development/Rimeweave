import {
  motion,
  surface,
  type EntityAction,
  type ActionModel,
  type EntityRenderLayer,
} from "@dec-development/rimeweave/entity";
import type { Entity } from "@dec-development/rimeweave/runtime";
import { frostAura, frostPulse } from "./particles.mts";

export const model = {
  geometry: "geometry.winter_sentinel",
  texture: "textures/entity/sentinel",
  animations: {
    walk: "animation.winter_sentinel.walk",
    cast: "animation.winter_sentinel.cast",
    ward: "animation.winter_sentinel.ward",
    windup: "animation.winter_sentinel.windup",
    recover: "animation.winter_sentinel.recover",
    stagger: "animation.winter_sentinel.stagger",
    enrage: "animation.winter_sentinel.enrage",
    legacy: "animation.winter_sentinel.legacy",
  },
  clips: {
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
const castRadius = 6;

export function visibleThreats(self: Entity) {
  const nearby = self.nearbyEntities(castRadius, {
    predicate: (target) => threats.has(target.typeId) && target.isAlive,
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
  for (const target of visibleThreats(self)) {
    if (!target.damage(4, { cause: "magic", source: self }) || !target.isAlive) continue;
    target.addEffect("minecraft:slowness", { duration: 60, amplifier: 1 });
    target.emit(frostPulse);
  }
}
