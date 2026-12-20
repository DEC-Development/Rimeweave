import { Reveal } from "../../shared/reveal.mts";
import { defineBlock, type ScriptBlock } from "@dec-development/rimeweave/block";
import { defineItem } from "@dec-development/rimeweave/item";
import { defineRecipe } from "@dec-development/rimeweave/recipe";
import { component, At, defineContainerScreen, Image, Progress, Rect, Slot, Stack, Text, When } from "@dec-development/rimeweave/ui";

const BrewGauge = component((ticks: number) =>
  Reveal(Progress(ticks, {
    max: 100, width: 120, height: 4, color: "#65e7ed", background: "#344955",
  })),
);

const brewingScreen = defineContainerScreen({
  slots: [
    Slot(0, 18, 0, "Fuel"),
    Slot(1, 72, 0, "Shard"),
    Slot(2, 36, 36, "Bottle 1"),
    Slot(3, 72, 36, "Bottle 2"),
    Slot(4, 108, 36, "Bottle 3"),
  ],
  state: { ticks: 0, batch: "" },
  render({ ticks, batch }) {
    const label = { width: 32, color: "#494949" as const, shadow: false };
    const status = ticks === 100 ? "Ready" : batch || ticks ? ticks + "%" : "Idle";
    return Stack([
      At(39, 5, Text("Fuel", label)),
      At(93, 5, Text("Shard", label)),
      At(126, 5, Text(status, { ...label, align: "right" })),
      At(26, 18, Rect("#836047", 2, 6)),
      At(80, 18, Rect("#836047", 2, 6)),
      At(44, 29, Rect("#836047", 2, 7)),
      At(80, 29, Rect("#836047", 2, 7)),
      At(116, 29, Rect("#836047", 2, 7)),
      At(18, 22, Rect("#544c44", 126, 10)),
      At(19, 23, Rect("#d99659", 124, 8)),
      At(21, 25, BrewGauge(ticks)),
      At(135, 37, When(ticks === 100, Image("textures/item/frost_draught.png", 16, 16))),
    ]);
  },
});

export const frostDraught = defineItem({
  id: "frost_draught",
  displayName: "Frost Draught",
  texture: "textures/item/frost_draught",
  maxStackSize: 1,
  food: { nutrition: 0, alwaysEdible: true, convertsTo: "minecraft:glass_bottle" },
  use: { durationTicks: 32, animation: "drink" },
  onConsume(self, player) {
    player.addEffect("minecraft:speed", { duration: 600, amplifier: 1 });
  },
});

const fuel = "minecraft:blaze_powder";
const reagent = "minecraft:amethyst_shard";
const bottle = "minecraft:glass_bottle";
const bottleSlots = [2, 3, 4];

function updateBatch(self: ScriptBlock<{ batch: string; ticks: number }>) {
  const inventory = self.inventory;
  if (!inventory) return [];
  const bottles = bottleSlots.filter(slot => {
    const stack = inventory.get(slot);
    return stack?.typeId === bottle && stack.count === 1;
  });
  const ready = inventory.get(0)?.typeId === fuel && inventory.get(1)?.typeId === reagent;
  const batch = ready ? bottles.join(",") : "";
  if (self.data.batch !== batch) {
    self.data.batch = batch;
    self.data.ticks = 0;
  }
  if (!batch) {
    if (self.data.ticks === 100 && !bottleSlots.some(slot => inventory.get(slot)?.typeId === "winter_container:frost_draught"))
      self.data.ticks = 0;
    return [];
  }
  return bottles;
}

export const frostAlembic = defineBlock({
  id: "frost_alembic",
  displayName: "Frost Alembic",
  texture: "textures/block/frost_alembic",
  inventoryIcon: "textures/item/frost_alembic",
  model: { geometry: "models/block/frost_alembic.geo.json" },
  collision: { from: [1, 0, 1], to: [15, 3, 15] },
  selection: { from: [1, 0, 1], to: [15, 16, 15] },
  container: { rows: 3, title: "Frost Alembic", screen: brewingScreen },
  data: { batch: "", ticks: 0 },
  tickInterval: 10,
  render(self) {
    return self.data.ticks > 0 && self.data.ticks < 100 ? { light: 12 } : { light: 2 };
  },
  onContainerChange(self) {
    updateBatch(self);
  },
  onTick(self) {
    const inventory = self.inventory;
    if (!inventory) return;
    const bottles = updateBatch(self);
    if (!bottles.length) return;
    if (self.data.ticks < 90) {
      self.data.ticks += 10;
      return;
    }

    const completed = inventory.exchange([
      { slot: 0, consume: fuel },
      { slot: 1, consume: reagent },
      ...bottles.map(slot => ({
        slot, consume: bottle,
        result: { typeId: "winter_container:frost_draught", count: 1 },
      })),
    ]);
    self.data.ticks = completed ? 100 : 0;
    self.data.batch = "";
    if (completed) self.playSound({ java: "minecraft:block.brewing_stand.brew", bedrock: "random.potion.brewed" });
  },
});

export const alembicRecipe = defineRecipe({
  id: "frost_alembic",
  kind: "shaped",
  pattern: [" A ", " B ", "III"],
  key: { A: "minecraft:amethyst_shard", B: "minecraft:blaze_rod", I: "minecraft:packed_ice" },
  result: { item: frostAlembic.id },
});
