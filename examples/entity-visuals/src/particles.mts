import { defineParticle } from "@dec-development/rimeweave/particles";

export const frostPulse = defineParticle(
  "winter_visuals:frost_pulse",
  {},
  {
    texture: "textures/particle/snow",
    material: "particles_blend",
    emitter: {
      rate: { kind: "instant", count: 18 },
      duration: 0.1,
      shape: { kind: "sphere", radius: 0.15, direction: "outwards" },
    },
    particle: {
      lifetime: 0.6,
      speed: 1.4,
      appearance: {
        size: [0.12, 0.12],
        color: [0.45, 0.9, 1, ({ particle }) => 1 - particle.age / particle.lifetime],
      },
    },
  },
);

export const frostAura = defineParticle(
  "winter_visuals:frost_aura",
  {},
  {
    texture: "textures/particle/snow",
    material: "particles_blend",
    emitter: {
      duration: 0.8,
      rate: { kind: "steady", perSecond: 30, maxParticles: 36 },
      shape: { kind: "sphere", radius: 0.18, direction: "outwards" },
    },
    particle: {
      lifetime: 0.55,
      speed: 0.25,
      appearance: {
        size: [0.07, 0.07],
        color: [0.3, 0.8, 1, ({ particle }) => 1 - particle.age / particle.lifetime],
      },
    },
  },
);

// 霜环从脚边向外扩散，结束时刚好抵达施法边界。
export const castRadius = 6;
const waveStart = 0.25;
const waveLifetime = 0.5;

export const frostWave = defineParticle(
  "winter_visuals:frost_wave",
  {},
  {
    texture: "textures/particle/snow",
    material: "particles_blend",
    emitter: {
      rate: { kind: "instant", count: 96 },
      duration: 0.05,
      shape: {
        kind: "disc",
        radius: waveStart,
        surface: true,
        offset: [0, 0.25, 0],
        direction: "outwards",
      },
    },
    particle: {
      lifetime: waveLifetime,
      speed: (castRadius - waveStart) / waveLifetime,
      appearance: {
        size: [0.14, 0.14],
        color: [0.38, 0.9, 1, ({ particle }) => 1 - particle.age],
      },
    },
  },
);
