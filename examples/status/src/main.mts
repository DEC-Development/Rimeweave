import { defineAttribute, nativeAttributes } from "@dec-development/rimeweave/attributes";
import { defineEffect } from "@dec-development/rimeweave/effects";
import { defineEnchantment } from "@dec-development/rimeweave/enchantments";
import { defineItem } from "@dec-development/rimeweave/item";
import { attributes, effects, enchantments, world } from "@dec-development/rimeweave/runtime";

export const focus = defineAttribute({ id: "focus", defaultValue: 10, min: 0, max: 100 });

export const winterHaste = defineEffect({
  id: "winter_haste",
  displayName: "Winter Haste",
  category: "beneficial",
  icon: "textures/item/shard",
  color: 0x91d5ff,
  durationTicks: 200,
  stacking: "stack",
  maxStacks: 3,
  tickInterval: 40,
  modifiers: [
    { attribute: nativeAttributes.movementSpeed, operation: "multiplyBase", amount: 0.15 },
    { attribute: focus, operation: "add", amount: 5 },
  ],
  events: {
    onApply: ({ entity, effect }) => world.sendMessage(entity.id + " haste " + effect.stacks),
    onRefresh: ({ effect }) => world.sendMessage("Haste stacks: " + effect.stacks),
    onRemove: ({ reason }) => world.sendMessage("Haste ended: " + reason),
    onTick: ({ effect }) =>
      world.sendMessage("Haste remaining: " + effect.remainingTicks + " ticks"),
  },
});

attributes.changed.subscribe(({ attribute, current, previous }) => {
  if (attribute === focus) world.sendMessage("Focus: " + previous.value + " -> " + current.value);
});

export const frostEdge = defineEnchantment({
  id: "frost_edge",
  displayName: "Frost Edge",
  target: "sword",
  maxLevel: 3,
  modifiers: [{ attribute: focus, operation: "add", amount: 4 }],
  events: {
    onHit: ({ entity, level }) => {
      effects.apply(entity, winterHaste, { stacks: level });
    },
  },
});

defineItem({
  id: "frost_rune",
  displayName: "Frost Rune",
  texture: "textures/item/wand",
  events: {
    onUse: ({ player }) => {
      const entity = world.getEntity(player.id);
      if (!entity) return;
      effects.apply(entity, winterHaste);
      world.sendMessage("Focus: " + attributes.get(entity, focus)?.value);
    },
  },
});

defineItem({
  id: "frost_blade",
  displayName: "Frost Blade",
  texture: "textures/item/wand",
  tool: { kind: "sword", tier: "iron" },
  weapon: { attackDamage: 6 },
  events: {
    onUse: ({ player }) => {
      const entity = world.getEntity(player.id);
      if (entity && enchantments.apply(entity, frostEdge, 2)) {
        world.sendMessage("Frost Edge II");
      }
    },
  },
});
