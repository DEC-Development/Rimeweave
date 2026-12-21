import { defineParticle } from "@dec-development/rimeweave/particles";

export const tracer = defineParticle(
  "frostfang:tracer",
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
  "frostfang:impact",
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
