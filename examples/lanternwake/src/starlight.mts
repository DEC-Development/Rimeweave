import { defineParticle } from "@dec-development/rimeweave/particles";
import { particles, vec, type DimensionId, type Vector3 } from "@dec-development/rimeweave/runtime";

export const star = defineParticle("lanternwake:starlight", { r: 1, g: 1, b: 1, size: 0.2 }, {
  texture: "textures/particle/star",
  material: "particles_blend",
  emitter: {
    rate: { kind: "instant", count: 1 },
    duration: 0.05,
    shape: { kind: "point", direction: [0, 1, 0] },
  },
  particle: {
    lifetime: 1.6,
    speed: 0.08,
    appearance: {
      size: [
        ({ vars, particle }) => vars.size * (1 - particle.age / particle.lifetime),
        ({ vars, particle }) => vars.size * (1 - particle.age / particle.lifetime),
      ],
      color: [({ vars }) => vars.r, ({ vars }) => vars.g, ({ vars }) => vars.b,
        ({ particle }) => 1 - particle.age / particle.lifetime],
      uv: { textureSize: [16, 16], origin: [0, 0], size: [16, 16] },
    },
  },
});

const colors = {
  honey: { r: 1, g: 0.71, b: 0.23 },
  mint: { r: 0.17, g: 1, b: 0.9 },
  iris: { r: 0.65, g: 0.43, b: 1 },
};

export function light(dimension: DimensionId, p: Vector3, color: keyof typeof colors, size = 0.2) {
  particles.spawn(star, { ...p, dimension }, { ...colors[color], size });
}

export function connect(id: DimensionId, a: Vector3, b: Vector3) {
  const delta = vec.subtract(b, a);
  for (let i = 0; i <= 14; i++)
    light(id, vec.add(a, vec.scale(delta, i / 14)), i % 3 ? "mint" : "honey", i % 3 ? 0.1 : 0.18);
}

export function halo(id: DimensionId, center: Vector3, radius: number) {
  for (let i = 0; i < 32; i++) {
    const angle = i * Math.PI / 16;
    light(id, vec.add(center, vec.of(radius * Math.cos(angle), 0.15 * Math.sin(3 * angle),
      radius * Math.sin(angle))), i % 4 ? "iris" : "honey", i % 4 ? 0.17 : 0.34);
  }
}
