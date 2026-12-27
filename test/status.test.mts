import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { bedrockStatusOperations } from "../lib/platforms/bedrock/content/status.mts";
import { createStatusRuntime } from "../sdk/status-runtime.mts";
import { calculateAttribute } from "../sdk/attribute-runtime.mts";
import { defineAttribute } from "../sdk/attributes.mts";
import { defineEffect } from "../sdk/effects.mts";
import { defineEnchantment } from "../sdk/enchantments.mts";
import { createGameEvents } from "../sdk/event-runtime.mts";
import type { Player } from "../sdk/runtime.d.mts";
import type { DataValue, Dimension } from "../sdk/game.mts";
import type { EnchantmentLevel } from "../sdk/enchantments.mts";

test("status effects stack, refresh, expire, and restore persistent bonuses", () => {
  let now = 0,
    tick = () => {},
    speed = 1;
  const data = new Map<string, DataValue>();
  const player = {
    id: "player",
    data: {
      get: (key: string) => data.get(key),
      set: (key: string, value: DataValue) => data.set(key, value),
      delete: (key: string) => data.delete(key),
    },
  } as unknown as Player;
  const world = {
    getEntity: (id: string) => (id === player.id ? player : undefined),
    getPlayers: () => [player],
    getDimension: (id: string) =>
      ({ getEntities: () => (id === "overworld" ? [player] : []) }) as unknown as Dimension,
  };
  const events = createGameEvents({ supports: () => false, subscribe: () => () => {} });
  let levels: EnchantmentLevel[] = [];
  const runtime = () =>
    createStatusRuntime(
      "winter",
      "bedrock",
      world,
      {
        runInterval(fn) {
          tick = fn;
          return 1;
        },
        clearRun() {
          tick = () => {};
        },
      },
      events,
      (op, args) => {
        switch (op) {
          case "status.tick":
            return now;
          case "attribute.get":
            return { base: speed, value: speed, writable: true };
          case "attribute.write":
            speed = Number(args.value);
            return true;
          case "enchantment.list":
            return args.slot === "mainhand" ? { itemId: "minecraft:iron_sword", levels } : null;
          case "enchantment.set":
            levels = args.level ? [{ id: String(args.typeId), level: Number(args.level) }] : [];
            return true;
          default:
            throw Error(op);
        }
      },
      [{ id: "rune", slot: "mainhand", items: ["minecraft:iron_sword"], maxLevel: 3 }],
    );
  const focus = defineAttribute({ id: "focus", defaultValue: 10, min: 0, max: 100 });
  const log: string[] = [];
  const haste = defineEffect({
    id: "haste",
    durationTicks: 20,
    maxStacks: 3,
    stacking: "stack",
    modifiers: [
      { attribute: focus, operation: "add", amount: 5 },
      { attribute: "movementSpeed", operation: "multiplyBase", amount: 0.1 },
    ],
    events: {
      onApply: ({ effect }) => {
        log.push("apply:" + effect.stacks);
      },
      onRefresh: ({ effect, previous }) => {
        log.push(previous.stacks + "->" + effect.stacks);
      },
      onRemove: ({ reason }) => {
        log.push(reason);
      },
    },
  });
  const rune = defineEnchantment({
    id: "rune",
    target: "sword",
    maxLevel: 3,
    modifiers: [{ attribute: focus, operation: "add", amount: 2 }],
    events: {
      onEquip: () => {
        log.push("equip");
      },
      onUnequip: () => {
        log.push("unequip");
      },
    },
  });
  let status = runtime();
  const register = () => {
    status.attributes.register(focus);
    status.effects.register(haste);
    status.enchantments.register(rune);
  };
  register();
  status.effects.apply(player, haste);
  now = 10;
  status.effects.apply(player, haste, { stacks: 2 });
  assert.equal(status.effects.get(player, haste)?.stacks, 3);
  assert.equal(status.effects.get(player, haste)?.remainingTicks, 20);
  assert.equal(status.attributes.get(player, focus)?.value, 25);
  assert.equal(speed, 1.3);
  assert.equal(status.enchantments.apply(player, rune, 2), true);
  assert.equal(status.attributes.get(player, focus)?.value, 29);
  status.dispose();
  status = runtime();
  register();
  tick();
  assert.equal(status.attributes.get(player, focus)?.value, 29);
  assert.equal(status.effects.get(player, haste)?.remainingTicks, 20);
  now = 30;
  tick();
  assert.equal(status.effects.get(player, haste), undefined);
  assert.equal(status.attributes.get(player, focus)?.value, 14);
  assert.equal(speed, 1);
  status.enchantments.remove(player, rune);
  assert.equal(status.attributes.get(player, focus)?.value, 10);
  assert.deepEqual(log, ["apply:1", "1->3", "equip", "expired", "unequip"]);
  for (const [policy, result] of [
    ["replace", 10],
    ["refresh", 20],
    ["extend", 30],
  ] as const) {
    const type = defineEffect({ id: policy, durationTicks: 20, stacking: policy, maxStacks: 3 });
    status.effects.register(type);
    status.effects.apply(player, type, { stacks: 2 });
    const state = status.effects.apply(player, type, { durationTicks: 10 });
    assert.equal(state?.remainingTicks, result);
    assert.equal(state?.stacks, policy === "replace" ? 1 : 2);
    status.effects.remove(player, type);
  }
  status.dispose();
});

test("Bedrock enchantment data is written to the item slot and preserves other lore", () => {
  let data: string | undefined,
    lore = ["Original lore"],
    writes = 0;
  const stack = {
    typeId: "minecraft:iron_sword",
    maxAmount: 1,
    getDynamicProperty: () => data,
    setDynamicProperty: (_key: string, value: string | undefined) => {
      data = value;
    },
    getLore: () => [...lore],
    setLore: (lines: string[]) => {
      lore = lines;
    },
    getComponent: () => undefined,
  };
  const player = {
    getComponent: () => ({
      getEquipmentSlot: () => ({
        getItem: () => stack,
        setItem: (item: unknown) => {
          assert.equal(item, stack);
          writes++;
        },
      }),
    }),
  };
  const invoke = new Function(
    "nativeWorld",
    "nativeEntity",
    bedrockStatusOperations.replaceAll('"__RIMEWEAVE_MOD_ID__"', '"winter"') +
      "\nreturn nativeStatusOperation;",
  )({}, () => player);
  const args = { id: "player", slot: "mainhand", typeId: "winter:edge", displayName: "Frost Edge" };
  assert.equal(invoke("enchantment.set", { ...args, level: 2 }), true);
  assert.deepEqual(invoke("enchantment.list", args), {
    itemId: "minecraft:iron_sword",
    levels: [{ id: "winter:edge", level: 2 }],
  });
  assert.deepEqual(lore, ["Original lore", "§7Frost Edge 2"]);
  assert.equal(invoke("enchantment.set", { ...args, level: 0 }), true);
  assert.deepEqual(lore, ["Original lore"]);
  assert.equal(data, undefined);
  assert.equal(writes, 2);
});

test("attribute operations follow native Java calculation order", () => {
  assert.equal(
    calculateAttribute(10, [
      { id: "flat", operation: "add", amount: 10 },
      { id: "base", operation: "multiplyBase", amount: 0.5 },
      { id: "total", operation: "multiplyTotal", amount: 0.5 },
      { id: "total2", operation: "multiplyTotal", amount: 1 },
    ]),
    90,
  );
});

test("data-mode addons include the actual status and enchantment adapters", async () => {
  const root = resolve("examples/workshop-data");
  const [bedrock] = await build(root, "bedrock", false);
  const be = unzipSync(readFileSync(bedrock)),
    prefix = "winter_workshop_data_BP/";
  const script = strFromU8(be[prefix + "scripts/status.js"]);
  assert.ok(script.includes("getDynamicProperty") && script.includes("setCurrentValue"));
  assert.ok(script.includes("frost_haste") && script.includes("frost_stride"));
  assert.ok(
    script.includes("scriptEventReceive") && !script.includes("__RIMEWEAVE_ENCHANT_PLANS__"),
  );
  const item = JSON.parse(strFromU8(be[prefix + "items/frost_berry.json"]));
  assert.ok(
    item["minecraft:item"].components["minecraft:custom_components"].includes(
      "winter_workshop_data:rw_item_frost_berry",
    ),
  );
  const [netease] = await build(root, "netease", false);
  const cn = unzipSync(readFileSync(netease));
  assert.ok(cn["behavior_pack/netease_effects/winter_workshop_data_frost_haste.json"]);
  assert.ok(cn["resource_pack/textures/ui/winter_workshop_data_frost_haste_effect.png"]);
  assert.ok(cn["behavior_pack/netease_enchants/frost_stride.json"]);
  assert.ok(cn["resource_pack/netease_enchants/frost_stride.json"]);
  const python = strFromU8(cn["behavior_pack/rimeweave_winter_workshop_data/status.py"]);
  for (const api of [
    "PlayerEatFoodServerEvent",
    "AddEffectToEntity",
    "RefreshEffectServerEvent",
    "AddModifier",
    "RemoveModifier",
    "modEnchantData",
  ])
    assert.ok(python.includes(api), api);
});
