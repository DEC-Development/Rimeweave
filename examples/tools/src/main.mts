import { defineItem } from "@dec-development/rimeweave/item";
import { items, world } from "@dec-development/rimeweave/runtime";

export const frostPickaxe = defineItem({
  id: "frost_pickaxe",
  displayName: "Frost Pickaxe",
  texture: "textures/item/pickaxe",
  tool: { kind: "pickaxe", tier: "iron", miningSpeed: 9, enchantability: 18 },
  weapon: { attackDamage: 5 },
  durability: 400,
  allowOffhand: true,
  repair: { items: ["minecraft:iron_ingot"] },
  events: {
    beforeMine(event) {
      if (event.block.y < -32) event.cancel();
    },
    onMineBlock({ block }) {
      world.sendMessage("Mined " + block.typeId);
    },
    onDurabilityChange({ previousRemaining, remaining }) {
      world.sendMessage(`Durability: ${previousRemaining} → ${remaining}`);
    },
    onBreak({ player }) {
      world.sendMessage(player.name + "'s pickaxe broke");
    },
    onRepair({ remaining }) {
      world.sendMessage("Pickaxe repaired: " + remaining);
    },
  },
});

export const frostSword = defineItem({
  id: "frost_sword",
  displayName: "Frost Sword",
  texture: "textures/item/sword",
  tool: { kind: "sword", tier: "diamond" },
  weapon: { attackDamage: 9 },
  durability: 800,
  wear: { onHit: 1, onMine: 2 },
  repair: { items: ["minecraft:diamond"] },
  events: {
    onHitEntity({ target }) {
      world.sendMessage("Hit " + target.typeId);
    },
    onBreak({ player }) {
      world.sendMessage(player.name + "'s sword broke");
    },
  },
});

export const frostAxe = defineItem({
  id: "frost_axe",
  displayName: "Frost Axe",
  texture: "textures/item/axe",
  tool: { kind: "axe", tier: "iron", miningSpeed: 8 },
  weapon: { attackDamage: 8 },
});

export const frostShovel = defineItem({
  id: "frost_shovel",
  displayName: "Frost Shovel",
  texture: "textures/item/shovel",
  tool: { kind: "shovel", tier: "stone", miningSpeed: 6 },
});

export const frostHoe = defineItem({
  id: "frost_hoe",
  displayName: "Frost Hoe",
  texture: "textures/item/hoe",
  tool: { kind: "hoe", tier: "iron" },
});

// A demonstration repair wand. Right-click while your damaged tool is in the offhand.
export const repairWand = defineItem({
  id: "repair_wand",
  displayName: "Repair Wand",
  texture: "textures/item/repair_wand",
  maxStackSize: 1,
  use: { cooldownTicks: 40 },
  events: {
    onUse({ player }) {
      const restored = items.repairHeld(player, 20, "offhand");
      world.sendMessage("Restored " + restored + " durability");
    },
  },
});
