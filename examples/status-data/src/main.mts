import { defineMod } from "@dec-development/rimeweave";
import { defineEffect } from "@dec-development/rimeweave/effects";
import { defineEnchantment } from "@dec-development/rimeweave/enchantments";
import { defineItem } from "@dec-development/rimeweave/item";

export const frostHaste = defineEffect({
  id: "frost_haste",
  displayName: "Frost Haste",
  category: "beneficial",
  icon: "textures/item/shard",
  color: 0x91d5ff,
  durationTicks: 200,
  stacking: "stack",
  maxStacks: 3,
  modifiers: [{ attribute: "movementSpeed", operation: "multiplyBase", amount: 0.2 }],
});

export const frostStride = defineEnchantment({
  id: "frost_stride",
  displayName: "Frost Stride",
  target: "feet",
  maxLevel: 3,
  modifiers: [{ attribute: "movementSpeed", operation: "multiplyBase", amount: 0.08 }],
});

defineItem({
  id: "frost_berry",
  displayName: "Frost Berry",
  texture: "textures/item/shard",
  food: { nutrition: 2, alwaysEdible: true, effects: [{ effect: frostHaste }] },
});

export default defineMod(({ firstSeen }) => {
  firstSeen((player) => player.give("status_data:frost_berry", 3));
});
