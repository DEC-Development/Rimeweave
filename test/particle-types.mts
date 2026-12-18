import { defineParticle, type ParticleAPI, type ParticleLocation } from "../sdk/particles.mts";

const snow = defineParticle(
  "demo:snow",
  { scale: 1, lifetime: 2 },
  {
    texture: "textures/particle/snow",
    emitter: { rate: { kind: "instant", count: ({ vars }) => vars.scale * 10 } },
    particle: {
      lifetime: ({ vars }) => vars.lifetime,
      appearance: {
        size: [(context) => context.vars.scale, (context) => context.particle.random[0]],
      },
    },
  },
);

export function checkParticleTypes(particles: ParticleAPI, position: ParticleLocation) {
  particles.spawn(snow, position);
  particles.spawn(snow, position, { scale: 2, lifetime: 0.5 });
  // @ts-expect-error An undeclared particle variable must fail type checking.
  particles.spawn(snow, position, { intensity: 1 });
  // @ts-expect-error Declared particle variables are numeric.
  particles.spawn(snow, position, { scale: "large" });
  // @ts-expect-error Resource identifiers must include a namespace.
  particles.spawn("snow", position);
}
