import { signal, projectileSignals } from "./bedrock-signals.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { validateContent } from "../lib/compiler/content.mts";
import { neteaseContent } from "../lib/platforms/netease/content/content.mts";
import { javaContentResources, javaContentSources } from "../lib/platforms/java/content/content-source.mts";
import { javaArmorClient } from "../lib/platforms/java/content/armor-source.mts";
import { build } from "../lib/build/build.mts";
import type { Files } from "../lib/build/artifacts.mts";

const root = resolve("examples/items");
test("food, equipment and model declarations lower into genuine native registrations and assets", async () => {
  const c = config(root),
    content = validateContent(c, await discoverDeclarations(c));
  const [stew, focus, helmet] = ["frost_stew", "frost_focus", "frost_helmet"].map(id => content.items.find(item => item.id === id)!);
  assert.ok(stew.food && focus.model && helmet.equipment?.slot === "head");
  for (const target of ["fabric", "neoforge"] as const) {
    const native = javaContentSources(c, content, target)["ContentInit.java"];
    assert.match(native, /FoodProperties\(6,7\.199999999999999f|FoodProperties\(6,7\.2f/);
    assert.match(native, /extends ArmorItem/);
    assert.match(native, /ArmorMaterial\(Map\.of/);
    assert.match(native, /getUseDuration\(ItemStack stack,LivingEntity entity\)\{return 30;/);
    assert.match(native, /finishUsingItem/);
    assert.match(native, /EquipmentSlot\.OFFHAND/);
    const client = javaArmorClient(c, content, target)!;
    assert.match(client, /CubeListBuilder\.create\(\)/);
    assert.match(client, /new CubeDeformation\(0\.5f\)/);
    assert.match(client, target === "fabric" ? /ArmorRenderer\.register/ : /getHumanoidArmorModel/);
  }
  const java: Files = {};
  javaContentResources(c, content, java);
  const model = JSON.parse(String(java["assets/winter_items/models/item/frost_focus.json"]));
  assert.equal(model.elements.length, 3);
  assert.ok(java["assets/winter_items/textures/models/armor/frost_helmet_layer_1.png"]);
  assert.ok(java["assets/winter_items/textures/models/armor/frost_leggings_layer_2.png"]);
  assert.deepEqual(JSON.parse(String(java["data/minecraft/tags/item/head_armor.json"])).values, [
    "winter_items:frost_helmet",
  ]);
  const netease: Files = {};
  const data = { blocks: [], items: content.items.filter(item => !item.tool && !item.ranged && !item.projectile && !item.throwable).map(({ events, ...item }) => item) };
  neteaseContent(c, validateContent({ ...c, mode: "rules", targets: ["netease"] }, data), netease);
  const food = JSON.parse(
    String(netease["behavior_pack/netease_items_beh/winter_items_frost_stew.json"]),
  )["minecraft:item"];
  assert.equal(food.components["minecraft:food"].saturation_modifier, "normal");
  assert.equal(food.components["minecraft:use_duration"], 24);
  const armor = JSON.parse(
    String(netease["behavior_pack/netease_items_beh/winter_items_frost_helmet.json"]),
  )["minecraft:item"];
  assert.equal(armor.description.custom_item_type, "armor");
  assert.equal(armor.components["netease:armor"].armor_slot, 0);
  assert.ok(netease["resource_pack/attachables/rimeweave/frost_helmet.json"]);
  assert.throws(
    () => validateContent(c, { blocks: [], items: [{ ...stew, food: { nutrition: -1 } }] }),
    /nutrition/,
  );
  assert.throws(
    () => validateContent(c, { blocks: [], items: [{ ...helmet, maxStackSize: 4 }] }),
    /stack size one/,
  );
});

test("a built Bedrock addon runs item use, food and equipment callbacks through the shared content runtime", async () => {
  const [artifact] = await build(root, "bedrock", false);
  const files = unzipSync(readFileSync(artifact)),
    bp = "winter_items_BP/",
    rp = "winter_items_RP/";
  const definition = (id: string) =>
    JSON.parse(strFromU8(files[bp + "items/" + id + ".json"]))["minecraft:item"].components;
  assert.deepEqual(definition("frost_stew")["minecraft:food"], {
    nutrition: 6,
    saturation_modifier: 0.6,
    can_always_eat: true,
    using_converts_to: "minecraft:bowl",
  });
  assert.deepEqual(definition("frost_helmet")["minecraft:wearable"], {
    slot: "slot.armor.head",
    protection: 3,
  });
  assert.deepEqual(definition("frost_focus")["minecraft:use_modifiers"], {
    use_duration: 1.5,
    movement_modifier: 0.2,
  });
  assert.equal(definition("frost_charm")["minecraft:allow_off_hand"], true);
  assert.ok(files[rp + "models/entity/rimeweave/frost_focus.geo.json"]);
  const armor = JSON.parse(strFromU8(files[rp + "attachables/rimeweave/frost_helmet.json"]));
  assert.equal(
    armor["minecraft:attachable"].description.geometry.default,
    "geometry.rimeweave.winter_items.frost_helmet.worn",
  );
  assert.ok(files[rp + "models/entity/rimeweave/frost_helmet.armor.geo.json"]);
  type Handler = (event: Record<string, unknown>) => void;
  const components = new Map<string, Record<string, Handler>>(),
    messages: string[] = [],
    ticks: (() => void)[] = [];
  const initialize = signal();
  const equipped = new Map<string, { typeId: string; amount: number }>();
  const player = {
    id: "p",
    name: "Alex",
    typeId: "minecraft:player",
    getComponent: () => ({ getEquipment: (slot: string) => equipped.get(slot) }),
  };
  const mock = {
    world: {
      afterEvents: projectileSignals(),
      beforeEvents: {
        worldInitialize: initialize,
        playerBreakBlock: signal(),
      },
      getAllPlayers: () => [player],
      sendMessage: (text: string) => messages.push(text),
    },
    system: {
      runInterval(fn: () => void) {
        ticks.push(fn);
        return ticks.length;
      },
      clearRun() {},
    },
  };
  const globals = globalThis as Record<string, unknown>;
  globals.__rwItemsMock = mock;
  const native =
    "data:text/javascript;base64," +
    Buffer.from(
      "export const world=globalThis.__rwItemsMock.world;export const system=globalThis.__rwItemsMock.system;export class MolangVariableMap {} export class ItemStack {} export class BlockPermutation {}",
    ).toString("base64");
  try {
    const script = strFromU8(files[bp + "scripts/main.js"]).replaceAll(
      'from "@minecraft/server"',
      'from "' + native + '"',
    );
    await import("data:text/javascript;base64," + Buffer.from(script).toString("base64"));
    initialize.fire({
      itemComponentRegistry: {
        registerCustomComponent: (id: string, callbacks: Record<string, Handler>) =>
          components.set(id, callbacks),
      },
    });
    assert.equal(ticks.length, 1);
    ticks[0](); // empty equipment baseline
    const stew = components.get("winter_items:rw_item_frost_stew")!;
    const focus = components.get("winter_items:rw_item_frost_focus")!;
    stew.onUse({ source: player, itemStack: { typeId: "winter_items:frost_stew", amount: 1 } });
    stew.onConsume({ source: player, itemStack: { typeId: "winter_items:frost_stew", amount: 1 } });
    focus.onUse({ source: player, itemStack: { typeId: "winter_items:frost_focus", amount: 1 } });
    focus.onCompleteUse({
      source: player,
      itemStack: { typeId: "winter_items:frost_focus", amount: 1 },
    });
    equipped.set("Head", { typeId: "winter_items:frost_helmet", amount: 1 });
    equipped.set("Offhand", { typeId: "winter_items:frost_charm", amount: 1 });
    ticks[0]();
    assert.deepEqual(messages, [
      "Alex started eating",
      "Alex finished the stew",
      "Alex began charging",
      "Alex released frost",
      "Alex equipped frost armor in head",
      "Alex equipped a frost charm",
    ]);
    ticks[0]();
    assert.equal(messages.length, 6);
    equipped.delete("Head");
    equipped.delete("Offhand");
    ticks[0]();
    assert.deepEqual(messages.slice(6), [
      "Alex removed frost armor from head",
      "Alex removed a frost charm",
    ]);
  } finally {
    delete globals.__rwItemsMock;
  }
});
