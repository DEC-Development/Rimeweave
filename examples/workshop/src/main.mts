import { defineEntity } from "@dec-development/rimeweave/entity";
import { defineBlock } from "@dec-development/rimeweave/block";
import { defineItem } from "@dec-development/rimeweave/item";
import { defineRecipe } from "@dec-development/rimeweave/recipe";
import { defineDamageType } from "@dec-development/rimeweave/combat";
import { combat, world, events } from "@dec-development/rimeweave/runtime";

export const frostStorage = defineBlock({
  id: "frost_storage",
  texture: "textures/block/frost",
  container: { rows: 3, title: "Frost Storage" },
  events: {
    onInteract({ player, block }) {
      const owner = world.getEntity(player.id);
      if (!owner) return;
      const inventory = owner.dimension.getInventory(block);
      if (inventory) owner.data.set("storageSlots", inventory.size);
    },
  },
});
export const frostTable = defineBlock({
  id: "frost_table",
  texture: "textures/block/crystal",
  craftingTable: { title: "Frost Workshop" },
});
export const frostShard = defineItem({ id: "frost_shard", texture: "textures/item/shard" });
export const frostPickaxe = defineItem({
  id: "frost_pickaxe",
  texture: "textures/item/shard",
  tool: { kind: "pickaxe", tier: "diamond" },
});
export const frostStorageRecipe = defineRecipe({
  id: "storage",
  kind: "shaped",
  pattern: ["WWW", "W W", "WWW"],
  key: { W: { tag: "minecraft:planks" } },
  result: { item: frostStorage.id },
});
export const frostTableRecipe = defineRecipe({
  id: "worktable",
  kind: "shapeless",
  ingredients: ["minecraft:crafting_table", "minecraft:packed_ice"],
  result: { item: frostTable.id },
});
export const frostShardRecipe = defineRecipe({
  id: "workshop_shard",
  kind: "shaped",
  station: frostTable.id,
  pattern: [" I ", "ISI", " I "],
  key: { I: "minecraft:ice", S: "minecraft:amethyst_shard" },
  result: { item: frostShard.id, count: 4 },
});
export const frostPickaxeRecipe = defineRecipe({
  id: "workshop_pickaxe",
  kind: "shaped",
  station: frostTable.id,
  pattern: ["FFF", " S ", " S "],
  key: { F: frostShard.id, S: "minecraft:stick" },
  result: { item: frostPickaxe.id },
});
export const smelt = defineRecipe({
  id: "smelt_shard",
  kind: "smelting",
  ingredient: "minecraft:amethyst_shard",
  result: { item: frostShard.id },
});
export const cut = defineRecipe({
  id: "cut_shard",
  kind: "stonecutting",
  ingredient: "minecraft:amethyst_block",
  result: { item: frostShard.id, count: 2 },
});
export const smith = defineRecipe({
  id: "upgrade_pickaxe",
  kind: "smithing",
  template: "minecraft:netherite_upgrade_smithing_template",
  base: "minecraft:diamond_pickaxe",
  addition: "minecraft:netherite_ingot",
  result: { item: frostPickaxe.id },
});
export const frostDummy = defineEntity({
  id: "frost_dummy",
  health: 40,
  size: { width: 0.8, height: 0.9 },
  damageResistance: { fire: 1, projectile: 0.5 },
  java: { model: "pig" },
  client: { texture: "textures/entity/frostling", geometry: "geometry.frostling" },
});

export const frostDamage = defineDamageType({ id: "frost", category: "magic", cause: "magic" });
combat.beforeDamage.subscribe((event) => {
  if (event.target.typeId === "minecraft:villager") event.cancel();
  else if (event.amount > 20) event.setAmount(20);
});
combat.afterDamage.subscribe((event) => {
  if (event.applied)
    world.sendMessage(
      `Frost damage ${event.healthLost ?? event.amount}${event.critical ? " (critical)" : ""}`,
    );
});
export const frostWand = defineItem({
  id: "frost_wand",
  texture: "textures/item/wand",
  maxStackSize: 1,
  use: { cooldownTicks: 20 },
  events: {
    onUse({ player }) {
      const caster = world.getEntity(player.id);
      if (!caster) return;
      for (const target of caster.dimension.getEntities({
        location: caster.position,
        radius: 5,
        exclude: [caster],
        predicate: (e) => e.health !== undefined,
      })) {
        if (target.typeId === "winter_workshop:frost_dummy")
          combat.setResistance(target, frostDamage, 0.25);
        combat.deal(target, {
          type: frostDamage,
          amount: 12,
          source: caster,
          critical: { chance: 0.25, multiplier: 1.5 },
        });
      }
    },
  },
});
if (events.entity.hurt.before.supported)
  events.entity.hurt.before.subscribe((event) => {
    if (event.entity.typeId === "winter_workshop:frost_dummy" && event.cause === "fall")
      event.cancel();
  });
