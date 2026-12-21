import { defineItem } from "@dec-development/rimeweave/item";
import { defineBlock } from "@dec-development/rimeweave/block";
import { defineParticle } from "@dec-development/rimeweave/particles";
import { fights, Grip } from "./duel.mts";

export const grips = new Map<string, Grip>();
export const breaker = defineItem({
  id: "breaker",
  displayName: "沉星 · 蓄力锤",
  texture: "textures/item/breaker",
  maxStackSize: 1,
  weapon: { attackDamage: 7 },
  onHitEntity(self, player, { target }) {
    fights.get(target.id)?.clash(player, "breaker", grips.get(player.id));
  },
});
export const sabre = defineItem({
  id: "sabre",
  displayName: "流光 · 反刃",
  texture: "textures/item/sabre",
  maxStackSize: 1,
  weapon: { attackDamage: 8 },
  onHitEntity(self, player, { target }) {
    fights.get(target.id)?.clash(player, "sabre");
  },
});
export const fault = defineBlock({
  id: "fault",
  displayName: "断层 · 演武台",
  texture: "textures/block/fault",
  destroyTime: 1,
  light: 4,
});

export const warning = defineParticle(
  "iron_strider:warning",
  {},
  {
    texture: "textures/particle/flare",
    material: "particles_blend",
    emitter: {
      rate: { kind: "instant", count: 1 },
      duration: 0.05,
      shape: { kind: "sphere", radius: 0.01, direction: "outwards" },
    },
    particle: {
      lifetime: 0.36,
      speed: 0.05,
      appearance: { size: [0.24, 0.24], color: [1, 0.26, 0.06, 1] },
    },
  },
);
export const impact = defineParticle(
  "iron_strider:impact",
  {},
  {
    texture: "textures/particle/flare",
    material: "particles_blend",
    emitter: {
      rate: { kind: "instant", count: 50 },
      duration: 0.1,
      shape: { kind: "sphere", radius: 0.45, direction: "outwards" },
    },
    particle: {
      lifetime: 0.65,
      speed: 6,
      motion: { acceleration: [0, -6, 0], drag: 1 },
      appearance: {
        size: [0.18, 0.18],
        color: [1, 0.7, 0.19, ({ particle }) => 1 - particle.age / particle.lifetime],
      },
    },
  },
);
export const parry = defineParticle(
  "iron_strider:parry",
  {},
  {
    texture: "textures/particle/flare",
    material: "particles_blend",
    emitter: {
      rate: { kind: "instant", count: 32 },
      duration: 0.05,
      shape: { kind: "sphere", radius: 0.2, direction: "outwards" },
    },
    particle: {
      lifetime: 0.42,
      speed: 5,
      appearance: {
        size: [0.1, 0.22],
        color: [0.31, 0.98, 1, ({ particle }) => 1 - particle.age / particle.lifetime],
      },
    },
  },
);

export const wake = defineParticle(
  "iron_strider:wake",
  {},
  {
    texture: "textures/particle/flare",
    material: "particles_blend",
    emitter: {
      rate: { kind: "steady", perSecond: 66, maxParticles: 48 },
      duration: 2.3,
      shape: { kind: "sphere", radius: 0.18, direction: "outwards" },
    },
    particle: {
      lifetime: 0.4,
      speed: 1.1,
      appearance: {
        size: [0.12, 0.22],
        color: [0.24, 0.93, 1, ({ particle }) => 1 - particle.age / particle.lifetime],
      },
    },
  },
);
export const embers = defineParticle(
  "iron_strider:embers",
  {},
  {
    texture: "textures/particle/flare",
    material: "particles_blend",
    emitter: {
      rate: { kind: "steady", perSecond: 34, maxParticles: 32 },
      duration: 2.2,
      shape: { kind: "sphere", radius: 0.52, direction: "outwards" },
    },
    particle: {
      lifetime: 0.52,
      speed: 0.65,
      motion: { acceleration: [0, 2, 0], drag: 0.4 },
      appearance: {
        size: [0.08, 0.15],
        color: [1, 0.52, 0.12, ({ particle }) => 1 - particle.age / particle.lifetime],
      },
    },
  },
);
