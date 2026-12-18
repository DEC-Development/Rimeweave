import { defineItem, defineProjectile } from "@dec-development/rimeweave/item";
import { world } from "@dec-development/rimeweave/runtime";

export const shard = defineProjectile({
  id: "frost_shard",
  texture: "textures/item/arrow",
  damage: 7,
  speed: 3,
  gravity: 0.05,
  events: {
    onLaunch({ projectile }) {
      world.sendMessage("Launched " + projectile.typeId);
    },
    onHitEntity({ target }) {
      world.sendMessage("Hit " + target.typeId);
    },
    onHitBlock({ block }) {
      world.sendMessage("Impact " + block.typeId);
    },
  },
});
export const orb = defineProjectile({
  id: "frost_orb",
  texture: "textures/item/orb",
  damage: 4,
  speed: 1.5,
  gravity: 0.03,
});
export const arrow = defineItem({
  id: "frost_arrow",
  texture: "textures/item/arrow",
  projectile: shard.id,
  allowOffhand: true,
});
export const bow = defineItem({
  id: "frost_bow",
  texture: "textures/item/bow",
  durability: 500,
  ranged: { kind: "bow", ammunition: arrow.id, chargeTicks: 20 },
  events: {
    onChargeStart({ player }) {
      world.sendMessage(player.name + " starts drawing");
    },
    onChargeRelease({ charge }) {
      world.sendMessage("Charge " + Math.round(charge * 100) + "%");
    },
  },
});
export const crossbow = defineItem({
  id: "frost_crossbow",
  texture: "textures/item/crossbow",
  ranged: { kind: "crossbow", ammunition: arrow.id, chargeTicks: 25 },
  events: {
    onChargeStart({ player }) {
      world.sendMessage(player.name + " starts drawing");
    },
    onChargeRelease({ charge }) {
      world.sendMessage("Charge " + Math.round(charge * 100) + "%");
    },
  },
});
export const snowball = defineItem({
  id: "frost_ball",
  texture: "textures/item/orb",
  projectile: orb.id,
  throwable: {},
  maxStackSize: 16,
});
export const chargedBall = defineItem({
  id: "charged_ball",
  texture: "textures/item/orb",
  projectile: orb.id,
  throwable: { chargeTicks: 15 },
  maxStackSize: 16,
});
