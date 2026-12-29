import { signal, projectileSignals } from "./bedrock-signals.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { validateContent } from "../lib/compiler/content.mts";
import { toolProfile } from "../lib/compiler/tools/tool-profile.mts";
import { javaContentResources, javaContentSources } from "../lib/platforms/java/content/content-source.mts";
import { build } from "../lib/build/build.mts";
import type { Files } from "../lib/build/artifacts.mts";

const runtimeRoot = resolve("examples/items");
const dataRoot = resolve("examples/workshop-data");
test("tool declarations generate real Java tier registrations, item tags and explicit repair materials", async () => {
  const c = config(runtimeRoot),
    content = validateContent(c, await discoverDeclarations(c));
  const tools = content.items.filter(item => item.tool);
  const [pick, sword, axe, shovel, hoe] = tools;
  assert.deepEqual(
    tools.map((item) => toolProfile(item)!.kind),
    ["pickaxe", "sword", "axe", "shovel", "hoe"],
  );
  assert.equal(toolProfile(axe)!.durability, 250);
  assert.equal(toolProfile(shovel)!.miningSpeed, 6);
  assert.equal(toolProfile(hoe)!.onMine, 1);
  for (const target of ["fabric", "neoforge"] as const) {
    const sources = javaContentSources(c, content, target);
    const native = sources["ContentInit.java"];
    for (const name of ["Pickaxe", "Sword", "Axe", "Shovel", "Hoe"])
      assert.ok(native.includes("extends " + name + "Item"));
    assert.match(native, /DiggerItem\.createAttributes\(TIER_\d+,4f,/);
    assert.match(native, /SwordItem\.createAttributes\(TIER_\d+,8,/);
    assert.match(native, /getSpeed\(\)\{return 9f;\}/);
    assert.match(native, /minecraft:iron_ingot/);
    assert.match(
      native,
      /ContentEvents\.wear\(attacker,stack,1,EquipmentSlot\.MAINHAND,"attack"\)/,
    );
    assert.match(sources["ContentEvents.java"], /stack\.hurtAndBreak\(amount,actor,slot\)/);
    assert.match(
      sources["ContentEvents.java"],
      /stack\.setDamageValue\(stack\.getDamageValue\(\)-actual\)/,
    );
  }
  const resources: Files = {};
  javaContentResources(c, content, resources);
  assert.deepEqual(JSON.parse(String(resources["data/minecraft/tags/item/pickaxes.json"])).values, [
    "winter_items:frost_pickaxe",
  ]);
  assert.equal(
    JSON.parse(String(resources["assets/winter_items/models/item/frost_sword.json"])).parent,
    "minecraft:item/handheld",
  );
  assert.throws(
    () =>
      validateContent(c, {
        blocks: [],
        items: [{ ...pick, tool: { kind: "pickaxe", miningSpeed: 0 } }],
      }),
    /mining speed/,
  );
  assert.throws(
    () => validateContent(c, { blocks: [], items: [{ ...pick, weapon: { attackDamage: -1 } }] }),
    /attack damage/,
  );
  assert.throws(
    () =>
      validateContent(
        { ...c, mode: "rules", targets: ["netease"] },
        {
          blocks: [],
          items: [{ ...sword, events: undefined, repair: { items: ["minecraft:stick"] } }],
        },
      ),
    /fixed by tool tier/,
  );
});

test("rules-mode tools build NetEase native definitions and Bedrock managed wear", async () => {
  const [cn] = await build(dataRoot, "netease", false);
  const files = unzipSync(readFileSync(cn));
  const pick = JSON.parse(
    strFromU8(files["behavior_pack/netease_items_beh/winter_workshop_data_frost_pickaxe.json"]),
  )["minecraft:item"];
  assert.equal(pick.description.custom_item_type, "weapon");
  assert.deepEqual(pick.components["netease:weapon"], {
    type: "pickaxe",
    level: 2,
    speed: 9,
    attack_damage: 5,
    enchantment: 18,
  });
  assert.equal(pick.components["minecraft:max_damage"], 400);
  const [be] = await build(dataRoot, "bedrock", false);
  const pack = unzipSync(readFileSync(be));
  const script = strFromU8(pack["winter_workshop_data_BP/scripts/main.js"]);
  assert.match(script, /installToolWear\(world,system,\[/);
  assert.match(script, /winter_workshop_data:rw_wear_frost_pickaxe/);
});

for (const minecraft of ["1.21.50", "1.26.71"])
test(`Bedrock ${minecraft} tool runtime applies actual wear once, cancels mining and repairs the held stack`, async () => {
  const [artifact] = await build(runtimeRoot, "bedrock", false, { minecraft });
  const files = unzipSync(readFileSync(artifact)),
    bp = "winter_items_BP/";
  const def = (id: string) =>
    JSON.parse(strFromU8(files[bp + "items/" + id + ".json"]))["minecraft:item"].components;
  assert.equal(def("frost_pickaxe")["minecraft:damage"].value, 4);
  assert.equal(def("frost_pickaxe")["minecraft:digger"].destroy_speeds[0].speed, 9);
  assert.ok(def("frost_pickaxe")["minecraft:tags"].tags.includes("minecraft:iron_tier"));
  assert.deepEqual(def("frost_pickaxe")["minecraft:repairable"].repair_items, [
    { items: ["minecraft:iron_ingot"], repair_amount: 100 },
  ]);
  assert.equal(def("frost_axe")["minecraft:durability"].max_durability, 250);
  type Handler = (event: any) => void;
  const init = signal(),
    beforeBreak = signal(),
    registered = new Map<string, Record<string, Handler>>();
  const messages: string[] = [],
    sounds: string[] = [],
    timers: (() => void)[] = [];
  let gameMode = "survival",
    chance = 100;
  function stack(id: string, max: number, damage: number) {
    const durability = { maxDurability: max, damage, getDamageChance: (_level: number) => chance };
    return {
      typeId: "winter_items:" + id,
      amount: 1,
      durability,
      getComponent(name: string) {
        return name === "minecraft:durability"
          ? durability
          : name === "minecraft:enchantable"
            ? { getEnchantment: () => ({ level: 2 }) }
            : undefined;
      },
    };
  }
  const pick = stack("frost_pickaxe", 400, 10),
    sword = stack("frost_sword", 800, 0),
    wand = stack("repair_wand", 1, 0);
  const hands: { Mainhand: typeof pick | undefined; Offhand: typeof pick | undefined } = {
    Mainhand: pick,
    Offhand: undefined,
  };
  const player = {
    typeId: "minecraft:player",
    id: "p",
    name: "Alex",
    getGameMode: () => gameMode,
    playSound: (name: string) => sounds.push(name),
    getComponent: () => ({
      getEquipment: (hand: keyof typeof hands) => hands[hand],
      getEquipmentSlot: (hand: keyof typeof hands) => ({
        getItem: () => hands[hand],
        setItem: (value: typeof pick | undefined) => {
          hands[hand] = value;
        },
      }),
    }),
  };
  const mock = {
    world: {
      afterEvents: projectileSignals(),
      beforeEvents: { worldInitialize: minecraft === "1.21.50" ? init : undefined, playerBreakBlock: beforeBreak },
      getAllPlayers: () => [player],
      sendMessage: (s: string) => messages.push(s),
    },
    system: {
      beforeEvents: minecraft === "1.26.71" ? { startup: init } : undefined,
      runInterval(fn: () => void) {
        timers.push(fn);
        return timers.length;
      },
      clearRun() {},
    },
  };
  const globals = globalThis as Record<string, unknown>;
  globals.__rwToolMock = mock;
  const native =
    "data:text/javascript;base64," +
    Buffer.from(
      "export const world=globalThis.__rwToolMock.world;export const system=globalThis.__rwToolMock.system;export class MolangVariableMap {} export class ItemStack {} export class BlockPermutation {}",
    ).toString("base64");
  try {
    const script = strFromU8(files[bp + "scripts/main.js"]).replaceAll(
      'from "@minecraft/server"',
      'from "' + native + '#' + minecraft + '"',
    );
    await import("data:text/javascript;base64," + Buffer.from(script).toString("base64"));
    init.fire({
      itemComponentRegistry: {
        registerCustomComponent: (id: string, callbacks: Record<string, Handler>) =>
          registered.set(id, callbacks),
      },
    });
    const wear = registered.get("winter_items:rw_wear_frost_pickaxe")!,
      callbacks = registered.get("winter_items:rw_item_frost_pickaxe")!;
    assert.ok(wear && callbacks);
    const block = {
      typeId: "minecraft:stone",
      dimension: { id: "minecraft:overworld" },
      location: { x: 1, y: -40, z: 3 },
    };
    const breaking = { player, block, cancel: false };
    beforeBreak.fire(breaking);
    assert.equal(breaking.cancel, true);
    const mined = {
      source: player,
      itemStack: pick,
      block,
      minedBlockPermutation: { type: { id: "minecraft:stone" } },
    };
    callbacks.onMineBlock(mined);
    wear.onMineBlock(mined);
    assert.equal(pick.durability.damage, 11);
    for (const tick of timers) tick();
    assert.ok(messages.includes("Mined minecraft:stone"));
    assert.ok(messages.includes("Durability: 390 → 389"));
    chance = 0;
    wear.onMineBlock(mined);
    assert.equal(pick.durability.damage, 11);
    chance = 100;
    gameMode = "creative";
    wear.onMineBlock(mined);
    assert.equal(pick.durability.damage, 11);
    gameMode = "survival";
    const hit = {
      attackingEntity: player,
      hitEntity: { id: "mob", typeId: "minecraft:pig" },
      itemStack: pick,
      hadEffect: true,
      durabilityDamage: 2,
    };
    wear.onBeforeDurabilityDamage(hit);
    assert.equal(hit.durabilityDamage, 0);
    wear.onHitEntity(hit);
    assert.equal(pick.durability.damage, 13);
    hands.Offhand = pick;
    hands.Mainhand = wand;
    registered.get("winter_items:rw_item_repair_wand")!.onUse({ source: player, itemStack: wand });
    for (const tick of timers) tick(); // repair happens in queued use callback
    assert.equal(pick.durability.damage, 0);
    for (const tick of timers) tick();
    assert.ok(messages.includes("Restored 13 durability"));
    assert.ok(messages.includes("Pickaxe repaired: 400"));
    hands.Mainhand = sword;
    const swordWear = registered.get("winter_items:rw_wear_frost_sword")!;
    swordWear.onHitEntity({ ...hit, itemStack: sword });
    assert.equal(sword.durability.damage, 1);
    hands.Mainhand = pick;
    pick.durability.damage = 399;
    wear.onMineBlock(mined);
    assert.equal(hands.Mainhand, undefined);
    assert.deepEqual(sounds, ["random.break"]);
    for (const tick of timers) tick();
    assert.ok(messages.includes("Alex's pickaxe broke"));
    assert.ok(messages.includes("Durability: 1 → 0"));
  } finally {
    delete globals.__rwToolMock;
  }
});
