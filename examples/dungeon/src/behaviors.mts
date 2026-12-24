import { defineEntity, ai } from "@dec-development/rimeweave/entity";

const appearance = {
  appearance: { model: "pig" as const },
  client: { texture: "textures/entity/frostling", geometry: "geometry.frostling" },
};

export const sentinel = defineEntity({
  ...appearance,
  id: "sentinel",
  health: 32,
  size: { width: 0.8, height: 0.9 },
  movement: 0.25,
  followRange: 20,
  attackDamage: 5,
  behaviors: [
    ai.float(0),
    ai.retaliate(0),
    ai.nearestTarget(1, { targets: ["zombie", "skeleton"] }),
    ai.avoid(1, {
      targets: ["zombie", "skeleton", "player"],
      distance: 10,
      walkSpeed: 1.2,
      sprintSpeed: 1.7,
      when: (self) => self.health < 10,
    }),
    ai.meleeAttack(2, {
      speedMultiplier: 1.2,
      when: (self) => self.health >= 10,
    }),
    ai.wander(5, { interval: 80, speedMultiplier: 0.8 }),
    ai.lookAtPlayer(5, { distance: 7 }),
    ai.randomLook(6),
  ],
});

export const herdwisp = defineEntity({
  ...appearance,
  id: "herdwisp",
  health: 16,
  size: { width: 0.8, height: 0.9 },
  movement: 0.22,
  breeding: { foods: ["minecraft:carrot", "minecraft:beetroot"] },
  behaviors: [
    ai.float(0),
    ai.panic(1, { speedMultiplier: 1.6 }),
    ai.avoid(2, { targets: ["wolf"], distance: 8, sprintSpeed: 1.6 }),
    ai.breed(3),
    ai.tempt(4, { items: ["minecraft:carrot", "minecraft:beetroot"], speedMultiplier: 1.15 }),
    ai.followParent(5, { speedMultiplier: 1.1 }),
    ai.wander(6, { speedMultiplier: 0.75 }),
    ai.lookAtPlayer(6),
    ai.randomLook(7),
  ],
});

export const nightwatch = defineEntity({
  ...appearance,
  id: "nightwatch",
  health: 24,
  size: { width: 0.8, height: 0.9 },
  movement: 0.24,
  followRange: 18,
  attackDamage: 4,
  behaviors: [
    ai.float(0),
    ai.nearestTarget(0, {
      targets: ["player"],
      when: (self) => !self.daytime,
    }),
    ai.panic(1, {
      speedMultiplier: 1.5,
      when: (self) => self.onFire || self.health < 5,
    }),
    ai.meleeAttack(2, {
      speedMultiplier: 1.2,
      when: (self) => !self.daytime && self.health >= 5 && !self.onFire,
    }),
    ai.wander(5, { when: (self) => self.daytime || !self.hasTarget }),
    ai.lookAtPlayer(5, { when: (self) => self.daytime }),
    ai.randomLook(6),
  ],
});
