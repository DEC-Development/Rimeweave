import { defineParticle } from "@dec-development/rimeweave/particles";
import { particles, vec, type DimensionId, type Vector3 } from "@dec-development/rimeweave/runtime";

export const star = defineParticle(
  "lanternwake:starlight",
  { r: 1, g: 1, b: 1, size: 0.2 },
  {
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
        color: [
          ({ vars }) => vars.r,
          ({ vars }) => vars.g,
          ({ vars }) => vars.b,
          ({ particle }) => 1 - particle.age / particle.lifetime,
        ],
        uv: { textureSize: [16, 16], origin: [0, 0], size: [16, 16] },
      },
    },
  },
);

const colors = {
  honey: { r: 1, g: 0.71, b: 0.23 },
  mint: { r: 0.17, g: 1, b: 0.9 },
  iris: { r: 0.65, g: 0.43, b: 1 },
};

export function light(
  dimension: DimensionId,
  position: Vector3,
  color: keyof typeof colors,
  size = 0.2,
) {
  particles.spawn(star, { ...position, dimension }, { ...colors[color], size });
}

export function connect(dimension: DimensionId, from: Vector3, to: Vector3) {
  const segments = 14;
  const step = vec.scale(vec.subtract(to, from), 1 / segments);
  for (let index = 0; index <= segments; index++) {
    const position = vec.add(from, vec.scale(step, index));
    if (index % 3 === 0) light(dimension, position, "honey", 0.18);
    else light(dimension, position, "mint", 0.1);
  }
}

export function halo(dimension: DimensionId, center: Vector3, radius: number) {
  const stars = 32;
  for (let index = 0; index < stars; index++) {
    const angle = (index * 2 * Math.PI) / stars;
    const ripple = 0.15 * Math.sin(3 * angle);
    const offset = vec.of(radius * Math.cos(angle), ripple, radius * Math.sin(angle));
    const position = vec.add(center, offset);
    if (index % 4 === 0) light(dimension, position, "honey", 0.34);
    else light(dimension, position, "iris", 0.17);
  }
}

export function trail(dimension: DimensionId, tip: Vector3, ageTicks: number) {
  const spacing = (0.6 + 0.5 * Math.sin(ageTicks / 8)) * 0.44;
  for (let index = 1; index <= 5; index++) {
    const position = vec.add(tip, vec.of(0, spacing * index, 0));
    light(dimension, position, index > 3 ? "iris" : "mint", 0.22);
  }
}
