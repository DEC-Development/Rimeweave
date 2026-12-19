import { defineParticle } from "@dec-development/rimeweave/particles";

const BASE_SPEED = 1;
let wind = 1;
export function setWind(value: number) { wind = value; }

export const snowBurst = defineParticle(
  "particles_demo:snow_burst",
  { scale: 1, count: 50 },
  {
    texture: "textures/particle/snow",
    estimate: { particles: 80, lifetimeTicks: 60, priority: 10 },
    material: "particles_blend",
    emitter: {
      rate: { kind: "instant", count: ({ vars }) => vars.count },
      duration: 1,
      shape: {
        kind: "sphere",
        radius: ({ vars }) => 0.35 * vars.scale,
        surface: true,
        direction: "outwards",
      },
    },
    particle: {
      lifetime: () => 1 + Math.random(),
      speed: () => BASE_SPEED + Math.random() * 4 * wind,
      motion: { acceleration: [0, -2, 0], drag: 1 },
      appearance: {
        size: [
          ({ vars, particle }) =>
            vars.scale *
            (0.08 + particle.random[0] * 0.08) *
            (1 - particle.age / particle.lifetime),
          ({ vars, particle }) =>
            vars.scale *
            (0.08 + particle.random[0] * 0.08) *
            (1 - particle.age / particle.lifetime),
        ],
        facing: "lookat_xyz",
        uv: { textureSize: [16, 16], origin: [0, 0], size: [16, 16] },
        color: [0.65, 0.86, 1, ({ particle }) => 1 - particle.age / particle.lifetime],
      },
    },
  },
);
