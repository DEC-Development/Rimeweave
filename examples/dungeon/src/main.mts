import "./behaviors.mts";
import { defineMod } from "@dec-development/rimeweave";
import { defineLootTable } from "@dec-development/rimeweave/loot";
import { defineBlock } from "@dec-development/rimeweave/block";
import { ai, defineEntity } from "@dec-development/rimeweave/entity";

const gems = defineLootTable({
  id: "gems",
  pools: [
    {
      rolls: [1, 2],
      entries: [
        { item: "minecraft:amethyst_shard", count: [1, 3], weight: 6 },
        { item: "minecraft:diamond", weight: 1 },
        { empty: true, weight: 2 },
      ],
    },
  ],
});
const relicDrops = defineLootTable({
  id: "relic_drops",
  context: "block",
  pools: [
    { entries: [{ table: gems }] },
    { chance: 0.2, entries: [{ item: "minecraft:gold_ingot" }] },
  ],
});
const guardianDrops = defineLootTable({
  id: "guardian_drops",
  context: "entity",
  pools: [
    { entries: [{ item: "minecraft:iron_ingot", count: [1, 4] }] },
    { killedByPlayer: true, chance: 0.5, entries: [{ table: gems }] },
  ],
});
export const relic = defineBlock({
  id: "relic",
  displayName: "Frozen Relic",
  texture: "textures/block/frost",
  model: { geometry: "models/block/relic.geo.json" },
  collision: { from: [2, 0, 2], to: [14, 12, 14] },
  selection: { from: [2, 0, 2], to: [14, 12, 14] },
  loot: relicDrops,
  light: 9,
});
const appearance = {
  appearance: { model: "pig" as const },
  client: { texture: "textures/entity/frostling", geometry: "geometry.frostling" },
};
export const wraith = defineEntity({
  ...appearance,
  id: "wraith",
  health: 20,
  size: { width: 0.7, height: 1.5 },
  movement: 0.24,
  attackDamage: 4,
  behaviors: [
    ai.float(0),
    ai.nearestTarget(0, { targets: ["player"] }),
    ai.fleeSun(1),
    ai.meleeAttack(3),
    ai.wander(5),
    ai.randomLook(6),
  ],
});
export const guardian = defineEntity({
  ...appearance,
  id: "guardian",
  health: 60,
  size: { width: 0.9, height: 1.4 },
  movement: 0.3,
  attackDamage: 8,
  loot: guardianDrops,
  behaviors: [
    ai.float(0),
    ai.retaliate(0),
    ai.nearestTarget(1, { targets: ["winter_dungeon:wraith", "spider"] }),
    ai.avoid(1, {
      targets: ["winter_dungeon:wraith"],
      distance: 10,
      when: (self) => self.health < 12,
    }),
    ai.leapAtTarget(2, { height: 0.5, when: (self) => self.health >= 12 }),
    ai.meleeAttack(3, { when: (self) => self.hasTarget && self.health >= 12 }),
    ai.lookAtTarget(4, { distance: 18 }),
    ai.openDoor(4),
    ai.wander(5),
  ],
});
export const summoner = defineEntity({
  ...appearance,
  id: "summoner",
  health: 35,
  size: { width: 0.8, height: 1.4 },
  movement: 0.2,
  behaviors: [
    ai.nearestTarget(0, { targets: ["player"] }),
    ai.summon(1, {
      entity: "winter_dungeon:wraith",
      count: 2,
      radius: 2,
      castTicks: 20,
      cooldownTicks: 100,
      cap: 6,
      capRadius: 16,
    }),
    ai.lookAtTarget(2),
    ai.wander(4),
  ],
});
export default defineMod(({ firstSeen }) =>
  firstSeen((player) => player.message("Explore the frozen relic and guardian. Summon winter_dungeon:sentinel, winter_dungeon:herdwisp or winter_dungeon:nightwatch to observe their AI.")),
);
