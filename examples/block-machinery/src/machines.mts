import { defineBlock } from "@dec-development/rimeweave/block";
import { defineLootTable } from "@dec-development/rimeweave/loot";

const supplies = defineLootTable({
  id: "supplies",
  context: "chest",
  pools: [
    {
      rolls: 2,
      entries: [
        { item: "minecraft:iron_ingot", count: [2, 4], weight: 4 },
        { item: "minecraft:bread", count: 2, weight: 2 },
      ],
    },
  ],
});
export const cache = defineBlock({
  id: "supply_cache",
  displayName: "Supply Cache",
  texture: "textures/block/frost",
  data: { visits: 0 },
  container: { rows: 3, loot: supplies },
  onInteract(self) {
    self.data.visits++;
  },
});

export const switchBlock = defineBlock({
  id: "frost_switch",
  displayName: "Frost Switch",
  texture: "textures/block/frost",
  data: { toggles: 0 },
  render(self) {
    return self.data.toggles % 2 === 0
      ? { redstone: { output: 0 } }
      : { redstone: { output: 15 }, light: 8 };
  },
  onInteract(self) {
    self.data.toggles++;
  },
});

export const furnace = defineBlock({
  id: "frost_furnace",
  displayName: "Frost Furnace",
  texture: "textures/block/frost",
  container: { rows: 1 },
  data: { ready: false },
  tickInterval: 10,
  async onTick(self) {
    if (!self.data.ready) {
      if (!self.inventory?.has("minecraft:raw_iron")) return;
      await self.waitTicks(100);
      if (!self.inventory?.take("minecraft:raw_iron")) return;
      self.data.ready = true;
    }
    // Keep the output pending if the player filled every slot while we waited.
    if (self.inventory?.add("minecraft:iron_ingot") === 0) self.data.ready = false;
  },
});
