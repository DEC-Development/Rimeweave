import { defineBlock } from "@dec-development/rimeweave/block";
import { defineItem, defineProjectile } from "@dec-development/rimeweave/item";
import { defineEntity, ai } from "@dec-development/rimeweave/entity";
import { vec } from "@dec-development/rimeweave/runtime";

export const frostCrystal = defineBlock({
  id: "frost_crystal",
  displayName: "Frost Crystal",
  texture: "textures/block/frost",
  states: { growth: [0, 1, 2], charged: [false, true] },
  variants: [{ when: { growth: 2 }, texture: "textures/block/crystal" }],
  collision: { from: [2, 0, 2], to: [14, 12, 14] },
  selection: { from: [2, 0, 2], to: [14, 12, 14] },
  onRandomTick(block) {
    const { dimension } = block;
    const current = dimension.getBlock(block);
    if (!current || current.typeId !== "frost_content:frost_crystal") return;
    const growth = Number(current.states.growth);
    if (growth < 2)
      dimension.setBlock(block, current.typeId, {
        growth: growth + 1,
        charged: current.states.charged,
      });
  },
});

export const frostStaff = defineItem({
  id: "frost_staff",
  displayName: "Frost Staff",
  texture: "textures/item/wand",
  durability: 500,
  cooldown: 20,
  data: { casts: 0 },
  onUse(self, caster) {
    const hit = caster.raycast(20);
    if (!hit) return;
    self.data.casts++;
    caster.sendMessage(`Frost casts: ${self.data.casts}`);
    for (const target of hit.nearbyEntities(3, {
      exclude: [caster],
      predicate: (entity) => entity.health !== undefined,
    })) {
      if (target.damage(4, { source: caster, cause: "magic" })) {
        target.addEffect("minecraft:slowness", { duration: 60, amplifier: 1 });
        target.applyImpulse(
          vec.scale(vec.normalize(vec.subtract(target.position, caster.position)), 0.6),
        );
      }
    }
    self.damage(1);
  },
});

export const frostShard = defineProjectile({
  id: "frost_shard",
  texture: "textures/item/shard",
  damage: 4,
  speed: 1.8,
  gravity: 0.04,
});

export const recallWand = defineItem({
  id: "recall_wand",
  displayName: "Recall Wand",
  texture: "textures/item/wand",
  cooldown: 80,
  onUse(_self, caster) {
    caster.run(async player => {
      const snapshot = player.motion.capture();
      player.sendMessage("Return in three seconds");
      await player.waitTicks(60);
      if (player.isAlive) player.motion.restore(snapshot);
    }, { channel: "recall" });
  },
});

export const airborneGuard = defineEntity({
  id: "airborne_guard",
  health: 30,
  size: { width: 0.8, height: 0.9 },
  movement: 0.25,
  navigation: "fly",
  gravity: false,
  client: {
    texture: "textures/entity/frostling",
    geometry: "geometry.frostling",
    animations: { hover: "animation.frostling.hover" },
  },
  actions: { idle: { play: "hover" } },
  behaviors: [
    ai.nearestTarget(1, { targets: ["zombie", "skeleton"] }),
    ai.rangedAttack(2, { projectile: "frost_content:frost_shard", distance: 12, interval: 25 }),
    ai.wander(5),
    ai.lookAtPlayer(6),
  ],
});
