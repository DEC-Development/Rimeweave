import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { validateContent } from "../lib/compiler/content.mts";
import { recipeResources } from "../lib/platforms/recipes.mts";
import { javaContentSources } from "../lib/platforms/java/content/content-source.mts";
import { javaDamageTypes } from "../lib/platforms/java/content/damage-types.mts";
import { javaEntitySource } from "../lib/platforms/java/entities/entity-source.mts";
import { build } from "../lib/build/build.mts";
import { createCombat } from "../sdk/combat-runtime.mts";
import { createGameAccess } from "../sdk/game-runtime.mts";
import type { Entity } from "../sdk/runtime.d.mts";
import type { Files } from "../lib/build/artifacts.mts";

const dataRoot = resolve("examples/workshop-data"),
  runtimeRoot = resolve("examples/workshop");
test("Bedrock recipes use native item identifiers and unlock stonecutting", () => {
  const c = config(dataRoot, "bedrock");
  const files: Files = {};
  recipeResources(c, { items: [], blocks: [], recipes: [{
    id: "cut", kind: "stonecutting", ingredient: "minecraft:end_stone_bricks",
    result: { item: "minecraft:bricks" },
  }] }, "bedrock", files);
  const recipe = JSON.parse(String(files[c.id + "_BP/recipes/cut.json"]))["minecraft:recipe_shapeless"];
  assert.deepEqual(recipe.ingredients, [{ item: "minecraft:end_bricks" }]);
  assert.equal(recipe.result.item, "minecraft:brick_block");
  assert.deepEqual(recipe.unlock, { context: "AlwaysUnlocked" });
});

test("shared recipes produce native Java formats and custom station recipes stay local", async () => {
  const c = config(dataRoot),
    declarations = await discoverDeclarations(c),
    content = validateContent(c, declarations);
  assert.equal(content.recipes?.length, 7);
  for (const target of ["fabric", "neoforge"] as const) {
    const files: Files = {};
    recipeResources(c, content, target, files);
    const base = `data/${c.id}/recipe/`;
    assert.equal(
      JSON.parse(String(files[base + "storage.json"])).type,
      "minecraft:crafting_shaped",
    );
    assert.equal(
      JSON.parse(String(files[base + "smelt_shard.json"])).result.id,
      c.id + ":frost_shard",
    );
    assert.equal(JSON.parse(String(files[base + "cut_shard.json"])).type, "minecraft:stonecutting");
    assert.equal(
      JSON.parse(String(files[base + "upgrade_pickaxe.json"])).type,
      "minecraft:smithing_transform",
    );
    assert.ok(!files[base + "workshop_shard.json"]);
    const java = javaContentSources(c, content, target)["ContentInit.java"];
    assert.match(java, /extends CraftingMenu/);
    assert.match(java, /ShapedRecipePattern\.of/);
    assert.match(java, /extends BaseContainerBlockEntity/);
    assert.match(java, /ContainerHelper\.saveAllItems/);
    assert.match(java, /ContainerHelper\.loadAllItems/);
    assert.match(java, /Containers\.dropContents/);
    assert.match(
      javaEntitySource(declarations.entities[0], "Dummy", c.id),
      /DamageTypeTags.IS_PROJECTILE/,
    );
  }
  assert.throws(
    () =>
      validateContent(c, {
        ...content,
        recipes: [
          {
            id: "bad",
            kind: "shaped",
            pattern: ["AA"],
            key: { B: "minecraft:stick" },
            result: { item: "frost_shard" },
          },
        ],
      }),
    /pattern\/key mismatch/,
  );
  assert.throws(
    () =>
      validateContent(c, {
        ...content,
        recipes: [
          {
            id: "bad",
            kind: "smelting",
            ingredient: "minecraft:stone",
            cookingTicks: 10,
            result: { item: "frost_shard" },
          },
        ],
      }),
    /native time/,
  );
});

test("Bedrock and NetEase packages contain registered recipes, custom containers and native resistance", async () => {
  for (const target of ["bedrock", "netease"] as const) {
    const [artifact] = await build(dataRoot, target, false),
      files = unzipSync(readFileSync(artifact));
    const bp = target === "bedrock" ? "winter_workshop_data_BP/" : "behavior_pack/",
      rp = target === "bedrock" ? "winter_workshop_data_RP/" : "resource_pack/";
    const obj = (path: string) => JSON.parse(strFromU8(files[path]));
    assert.equal(
      obj(bp + "recipes/workshop_shard.json")["minecraft:recipe_shaped"].tags[0],
      "winter_workshop_data_frost_table",
    );
    assert.equal(
      obj(bp + "recipes/smelt_shard.json")["minecraft:recipe_furnace"].input,
      "minecraft:amethyst_shard",
    );
    const resistance = obj(bp + "entities/frost_dummy.json")["minecraft:entity"].components[
      "minecraft:damage_sensor"
    ].triggers;
    assert.ok(
      resistance.some(
        (r: { cause: string; deals_damage: boolean }) => r.cause === "fire" && !r.deals_damage,
      ),
    );
    assert.ok(
      resistance.some(
        (r: { cause: string; damage_multiplier: number }) =>
          r.cause === "projectile" && r.damage_multiplier === 0.5,
      ),
    );
    if (target === "bedrock") {
      assert.equal(files[bp + "entities/rw_storage_frost_storage.json"], undefined);
      const block = obj(bp + "blocks/frost_table.json")["minecraft:block"].components;
      assert.equal(
        block["minecraft:crafting_table"].crafting_tags[0],
        "winter_workshop_data_frost_table",
      );
      assert.ok(
        obj(bp + "manifest.json").dependencies.some(
          (d: { module_name: string }) => d.module_name === "@minecraft/server-ui",
        ),
      );
      assert.match(strFromU8(files[bp + "scripts/main.js"]), /installStorage\(world,system,/);
    } else {
      const container = obj(bp + "netease_blocks/winter_workshop_data_frost_storage.json")[
        "minecraft:block"
      ];
      assert.equal(container.description.base_block, "netease_container");
      assert.equal(container.components["netease:block_container"].container_size, 27);
      assert.ok(
        obj(rp + "ui/_ui_defs.json").ui_defs.includes("ui/winter_workshop_data_storage_3.json"),
      );
    }
  }
});

test("damage calculation is synchronous, typed, native and never compensates health", async () => {
  const c = config(runtimeRoot),
    types = (await discoverDeclarations(c)).damageTypes;
  assert.equal(types.length, 1);
  const resources: Files = {};
  javaDamageTypes(c, types, resources);
  assert.ok(resources["data/winter_workshop/damage_type/frost.json"]);
  const combat = createCombat(c.id, () => 0.1);
  combat.register(types[0]);
  let health = 40,
    nativeCalls = 0;
  const data = new Map<string, unknown>();
  const target = {
    id: "mob",
    typeId: "minecraft:pig",
    get health() {
      return health;
    },
    data: {
      get: (key: string) => data.get(key),
      set: (key: string, val: unknown) => data.set(key, val),
      delete: (key: string) => data.delete(key),
    },
    damage(value: number, options: any) {
      nativeCalls++;
      assert.equal(options.damageType, "winter_workshop:frost");
      assert.equal(options.cause, "magic");
      health -= value;
      return true;
    },
  } as unknown as Entity;
  combat.setResistance(target, "magic", 0.5);
  combat.setResistance(target, types[0], 0.2);
  let retained: import("../sdk/combat.mts").BeforeCombatDamage | undefined;
  const unsubscribe = combat.beforeDamage.subscribe((e) => {
    retained = e;
    assert.equal(e.critical, true);
    assert.equal(e.amount, 12);
    e.setAmount(7);
  });
  const result = combat.deal(target, {
    type: types[0],
    amount: 20,
    critical: { chance: 0.25, multiplier: 1.5 },
  });
  assert.equal(result.healthLost, 7);
  assert.equal(health, 33);
  assert.equal(nativeCalls, 1);
  assert.throws(() => retained!.cancel(), /synchronous/);
  unsubscribe();
  const cancel = combat.beforeDamage.subscribe((e) => e.cancel());
  const canceled = combat.deal(target, { type: types[0], amount: 20 });
  assert.equal(canceled.applied, false);
  assert.equal(nativeCalls, 1);
  cancel();
  combat.setResistance(target, "magic", 1);
  assert.equal(combat.deal(target, { type: types[0], amount: 20 }).applied, false);
  assert.equal(nativeCalls, 1);
});

test("block inventory handles preserve native transfer and validate slots", () => {
  const operations: { op: string; args: Record<string, unknown> }[] = [];
  const game = createGameAccess(
    (op, args) => {
      operations.push({ op, args });
      if (op === "inventory.size") return 27;
      if (op === "entity.snapshot") return { inventorySize: 36 };
      if (op === "inventory.transfer") return 3;
      if (op === "inventory.get")
        return {
          typeId: "minecraft:iron_pickaxe",
          count: 1,
          durability: { max: 250, remaining: 200 },
        };
      return null;
    },
    (info) => ({ ...info, state: undefined, triggerEvent() {} }),
  );
  const block = game.dimension("overworld").getInventory({ x: 1.9, y: 64, z: -2.1 })!,
    player = game.entity({ id: "p", typeId: "minecraft:player" }).inventory!;
  assert.equal(block.size, 27);
  assert.equal(block.get(4)?.durability?.remaining, 200);
  assert.equal(block.transferTo(4, player), 3);
  assert.deepEqual(operations.at(-1), {
    op: "inventory.transfer",
    args: {
      dimension: "overworld",
      position: { x: 1, y: 64, z: -3 },
      slot: 4,
      target: { id: "p" },
    },
  });
  assert.throws(() => block.get(27), RangeError);
  assert.equal(block.transferTo(0, block), 0);
});

import { storagePlans } from "../lib/platforms/bedrock/storage/storage.mts";
import { bedrockStorageSource } from "../lib/platforms/bedrock/storage/legacy-storage.mts";
test("legacy structure-backed container preserves native stacks, reloads, and drops once", async () => {
  const c = config(dataRoot);
  const plans = storagePlans(c, validateContent(c, await discoverDeclarations(c)));
  const plan = plans[0];
  class Stack {
    typeId: string;
    amount: number;
    custom: string;
    constructor(typeId: string, amount: number, custom = "") { this.typeId = typeId; this.amount = amount; this.custom = custom; }
    readonly maxAmount = 64;
    clone() { return new Stack(this.typeId, this.amount, this.custom); }
    isStackableWith(other: Stack) { return this.typeId === other.typeId && this.custom === other.custom; }
  }
  class Inventory {
    slots: (Stack | undefined)[];
    readonly size: number;
    constructor(size: number) { this.size = size; this.slots = Array(size).fill(undefined); }
    getItem(slot: number) { return this.slots[slot]?.clone(); }
    setItem(slot: number, item?: Stack) { this.slots[slot] = item?.clone(); }
    clearAll() { this.slots.fill(undefined); }
  }
  const props = new Map<string, string>(), pages = new Map<string, (Stack | undefined)[]>(), components = new Map<string, any>();
  const dropped: Stack[] = [], scheduled: Promise<unknown>[] = [];
  let init: (event: any) => void = () => {};
  let blockType = plan.block, barrel = new Inventory(27);
  const location = { x: 10, y: 64, z: 5 };
  const block = {
    get typeId() { return blockType; },
    get permutation() { return blockType; },
    get dimension() { return dimension; }, location,
    setType(type: string) { blockType = type; barrel = new Inventory(27); },
    setPermutation(type: string) { blockType = type; },
    getComponent() { return blockType === "minecraft:barrel" ? { container: barrel } : undefined; },
  };
  const dimension = {
    id: "minecraft:overworld", getBlock: () => block,
    spawnItem(item: Stack) { dropped.push(item.clone()); return { remove() { dropped.pop(); } }; },
  };
  const world = {
    beforeEvents: { worldInitialize: { subscribe(fn: typeof init) { init = fn; } } },
    afterEvents: {},
    getDynamicProperty: (key: string) => props.get(key),
    setDynamicProperty(key: string, value?: string) { if(value===undefined)props.delete(key);else props.set(key,value); },
    structureManager: {
      createFromWorld(name: string) { pages.set(name,barrel.slots.map(item=>item?.clone())); },
      place(name:string) { block.setType("minecraft:barrel");barrel.slots=pages.get(name)!.map(item=>item?.clone()); },
      delete(name:string) { pages.delete(name); },
    },
  };
  const system = { currentTick: 1, run(fn: ()=>Promise<unknown>) { scheduled.push(fn()); } };
  let selections: (number|undefined)[] = [];
  class Form {
    title() { return this; } body() { return this; } button() { return this; }
    async show() { const selection=selections.shift();return { selection,canceled:selection===undefined }; }
  }
  const install = new Function("StructureSaveMode", bedrockStorageSource() + "\nreturn installStorage;")({World: "World"});
  const get = install(world,system,plans,Form);
  init({ blockComponentRegistry: { registerCustomComponent: (id:string,callbacks:any)=>components.set(id,callbacks) } });
  const component=components.get(plan.component), personal=new Inventory(36);
  const player={id:"p",name:"Player",dimension,location,getComponent:()=>({container:personal})};
  const original=new Stack("minecraft:iron_pickaxe",1,"native enchantment");
  personal.setItem(0,original);
  selections=[plan.size,undefined];
  component.onPlayerInteract({block,player});
  await scheduled.shift();
  assert.equal(personal.getItem(0),undefined);
  assert.deepEqual(get(dimension,location).getItem(0),original);
  assert.equal(blockType,plan.block);
  assert.equal(pages.size,1);
  const reloaded=install(world,system,plans,Form);
  assert.deepEqual(reloaded(dimension,location).getItem(0),original);
  selections=[0,undefined];component.onPlayerInteract({block,player});await scheduled.shift();
  assert.deepEqual(personal.getItem(0),original);
  selections=[plan.size,undefined];component.onPlayerInteract({block,player});await scheduled.shift();
  blockType="minecraft:air";
  component.onPlayerDestroy({block});
  component.onPlayerDestroy({block});
  assert.deepEqual(dropped,[original]);assert.equal(pages.size,0);assert.equal(blockType,"minecraft:air");

  const gridConfig=config(resolve("examples/container-ui"));
  const gridPlan=storagePlans(gridConfig,validateContent(gridConfig,await discoverDeclarations(gridConfig)))
    .find(value=>value.block==="winter_container:expedition_cache")!;
  blockType=gridPlan.block;
  const resolveGrid=install(world,system,[gridPlan],Form);
  init({blockComponentRegistry:{registerCustomComponent:(id:string,callbacks:any)=>components.set(id,callbacks)}});
  const grid=resolveGrid(dimension,location);
  const click=async (...buttons:number[])=>{
    selections=[...buttons,undefined];
    components.get(gridPlan.component).onPlayerInteract({block,player});
    await scheduled.shift();
  };
  const iron=(n:number)=>new Stack("minecraft:iron_ingot",n,"custom name");
  personal.setItem(0,iron(11));
  await click(72,28); // Closing with half selected does not remove anything.
  assert.deepEqual(personal.getItem(0),iron(11));
  assert.equal(pages.size,0);
  await click(72,28,3); // Odd stacks round up when taking half.
  assert.deepEqual(personal.getItem(0),iron(5));
  assert.deepEqual(grid.getItem(3),iron(6));
  await click(3,27,4,5,6); // Place one across multiple slots.
  assert.deepEqual(grid.getItem(3),iron(3));
  for(const index of [4,5,6])assert.deepEqual(grid.getItem(index),iron(1));
  await click(3,30,36);
  assert.deepEqual(personal.getItem(9),iron(2));
  personal.setItem(1,iron(63));
  await click(72,73,10); // Fill to 64 then place the overflow.
  assert.deepEqual(personal.getItem(1),iron(64));
  assert.deepEqual(grid.getItem(10),iron(4));
  personal.setItem(2,original);
  await click(74,10);
  assert.deepEqual(personal.getItem(2),iron(4));
  assert.deepEqual(grid.getItem(10),original);
  await click(74,28,10);
  assert.deepEqual(grid.getItem(10),original);
  assert.deepEqual(personal.getItem(2),iron(4));
  const savePage=world.structureManager.createFromWorld;
  world.structureManager.createFromWorld=()=>{throw Error("structure unavailable");};
  await click(74,20);
  world.structureManager.createFromWorld=savePage;
  assert.deepEqual(personal.getItem(2),iron(4));
  assert.equal(grid.getItem(20),undefined);
  assert.deepEqual(install(world,system,[gridPlan],Form)(dimension,location).getItem(10),original);
});
test("bundled Bedrock combat reaches native applyDamage and cancels before the target is touched", async () => {
  const [artifact] = await build(runtimeRoot, "bedrock", false),
    files = unzipSync(readFileSync(artifact));
  const current = new Map<string, any>(),
    messages: string[] = [],
    hits: { id: string; amount: number; options: any }[] = [],
    timers: { fn: () => void; ticks: number }[] = [],
    components = new Map<string, any>();
  const initializers: ((event: any) => void)[] = [];
  const dimension = { id: "minecraft:overworld", getEntities: () => [...current.values()] };
  function entity(id: string, typeId: string) {
    const health = { currentValue: 40, effectiveMax: 40 },
      properties = new Map<string, unknown>();
    const value = {
      id,
      typeId,
      name: id,
      dimension,
      location: { x: 0, y: 64, z: 0 },
      getVelocity: () => ({ x: 0, y: 0, z: 0 }),
      getViewDirection: () => ({ x: 1, y: 0, z: 0 }),
      isValid: () => true,
      getComponent: (name: string) => (name === "minecraft:health" ? health : undefined),
      getDynamicProperty: (key: string) => properties.get(key),
      setDynamicProperty: (key: string, val: unknown) => properties.set(key, val),
      applyDamage(amount: number, options: any) {
        hits.push({ id, amount, options });
        health.currentValue -= amount;
        return true;
      },
      sendMessage: (text: string) => messages.push(text),
    };
    current.set(id, value);
    return value;
  }
  const player = entity("player", "minecraft:player"),
    dummy = entity("dummy", "winter_workshop:frost_dummy"),
    villager = entity("villager", "minecraft:villager");
  const world = {
    beforeEvents: {
      worldInitialize: {
        subscribe(fn: (event: any) => void) {
          initializers.push(fn);
        },
      },
    },
    afterEvents: {},
    getEntity: (id: string) => current.get(id),
    getDimension: () => dimension,
    getAllPlayers: () => [player],
    sendMessage: (text: string) => messages.push(text),
  };
  const system = {
    runInterval(fn: () => void, ticks: number) {
      timers.push({ fn, ticks });
      return timers.length;
    },
    clearRun() {},
  };
  const globals = globalThis as Record<string, unknown>;
  globals.__workshopNative = { world, system };
  try {
    const native =
      "data:text/javascript;base64," +
      Buffer.from(
        "export const world=globalThis.__workshopNative.world;export const system=globalThis.__workshopNative.system;export class MolangVariableMap{};export class ItemStack{};export class BlockPermutation{};export const StructureSaveMode={World:'World'}",
      ).toString("base64");
    const ui =
      "data:text/javascript;base64," +
      Buffer.from("export class ActionFormData{}").toString("base64");
    const script = strFromU8(files["winter_workshop_BP/scripts/main.js"])
      .replaceAll('from "@minecraft/server"', `from "${native}"`)
      .replaceAll('from "@minecraft/server-ui"', `from "${ui}"`);
    await import("data:text/javascript;base64," + Buffer.from(script).toString("base64"));
    const registry = {
      registerCustomComponent: (id: string, callbacks: object) => components.set(id, callbacks),
    };
    initializers.forEach((fn) =>
      fn({ blockComponentRegistry: registry, itemComponentRegistry: registry }),
    );
    components
      .get("winter_workshop:rw_item_frost_wand")
      .onUse({
        source: player,
        itemStack: {
          typeId: "winter_workshop:frost_wand",
          amount: 1,
          getComponent: () => undefined,
        },
      });
    timers.filter((t) => t.ticks === 1).forEach((t) => t.fn());
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, "dummy");
    assert.ok([9, 13.5].includes(hits[0].amount));
    assert.equal(hits[0].options.cause, "magic");
    assert.equal(hits[0].options.damagingEntity, player);
    assert.equal(dummy.getComponent("minecraft:health")!.currentValue, 40 - hits[0].amount);
    assert.equal(villager.getComponent("minecraft:health")!.currentValue, 40);
    assert.ok(messages.some((m) => m.startsWith("Frost damage")));
  } finally {
    delete globals.__workshopNative;
  }
});
