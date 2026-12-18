import { defineBlock } from "@dec-development/rimeweave/block";
import { defineItem, defineProjectile } from "@dec-development/rimeweave/item";
import { defineEntity, ai } from "@dec-development/rimeweave/entity";
import { world, vec, events } from "@dec-development/rimeweave/runtime";
import type { DimensionId } from "@dec-development/rimeweave/runtime";

function dimensionId(id: string): DimensionId {
  if (id.includes("nether")) return "nether";
  if (id.includes("end")) return "end";
  return "overworld";
}

export const frostCrystal = defineBlock({
  id: "frost_crystal",
  displayName: "Frost Crystal",
  texture: "textures/block/frost",
  states: { growth: [0, 1, 2], charged: [false, true] },
  variants: [{ when: { growth: 2 }, texture: "textures/block/crystal" }],
  collision: { from: [2, 0, 2], to: [14, 12, 14] },
  selection: { from: [2, 0, 2], to: [14, 12, 14] },
  events: {
    onRandomTick({ block }) {
      const dimension = world.getDimension(dimensionId(block.dimensionId));
      const current = dimension.getBlock(block);
      if (!current || current.typeId !== "winter_gameplay:frost_crystal") return;
      const growth = Number(current.states.growth);
      if (growth < 2) dimension.setBlock(block, current.typeId, { growth: growth + 1, charged: current.states.charged });
    },
  },
});

export const frostWand = defineItem({
  id: "frost_wand",
  displayName: "Frost Wand",
  texture: "textures/item/wand",
  maxStackSize: 1,
  use: { cooldownTicks: 20 },
  events: {
    onUse({ player }) {
      const caster = world.getPlayers().find(value => value.id === player.id);
      if (!caster) return;
      const count = caster.data.get<number>("casts") ?? 0;
      caster.data.set("casts", count + 1);
      const center = vec.add(caster.position, vec.scale(caster.viewDirection, 3));
      for (const target of caster.dimension.getEntities({ location: center, radius: 3, exclude: [caster], predicate: entity => entity.health !== undefined })) {
        if (target.damage(4, { source: caster, cause: "magic" })) {
          target.addEffect("minecraft:slowness", { duration: 60, amplifier: 1 });
          target.applyImpulse(vec.scale(vec.normalize(vec.subtract(target.position, caster.position)), 0.6));
        }
      }
      caster.sendMessage(`Frost casts: ${count + 1}`);
    },
  },
});

export const frostShard = defineProjectile({ id: "frost_shard", texture: "textures/item/shard", damage: 4, speed: 1.8, gravity: 0.04 });
export const airborneGuard = defineEntity({
  id: "airborne_guard", health: 30, size: { width: 0.8, height: 0.9 }, movement: 0.25, navigation: "fly", gravity: false,
  client: { texture: "textures/entity/frostling", geometry: "geometry.frostling", animations: { hover: "animation.frostling.hover" }, animate: ["hover"] },
  behaviors: [
    ai.nearestTarget(1, { targets: ["zombie", "skeleton"] }),
    ai.rangedAttack(2, { projectile: "winter_gameplay:frost_shard", distance: 12, interval: 25 }),
    ai.wander(5),
    ai.lookAtPlayer(6),
  ],
});

events.entity.death.subscribe(({ entity, source }) => {
  if (!source) return;
  const killer = world.getEntity(source.id);
  if (killer?.typeId !== "minecraft:player") return;
  killer.data.set("kills", (killer.data.get<number>("kills") ?? 0) + 1);
});
