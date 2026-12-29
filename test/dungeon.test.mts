import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { build } from "../lib/build/build.mts";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { validateContent } from "../lib/compiler/content.mts";
import { validateLootTables } from "../lib/compiler/loot/validate.mts";
import { lootResources } from "../lib/platforms/loot.mts";
import { javaContentResources } from "../lib/platforms/java/content/content-source.mts";
import { javaBlockSource } from "../lib/platforms/java/content/block-source.mts";
import { javaEntitySource } from "../lib/platforms/java/entities/entity-source.mts";
import type { Files } from "../lib/build/backend.mts";
import { defineMultiblock } from "../sdk/multiblock.mts";

test("Bedrock loot preserves durability and treasure enchantment functions", () => {
  const c = config(resolve("examples/dungeon"), "bedrock");
  const table = {
    id: "equipment",
    pools: [{ entries: [{
      item: "minecraft:bow" as const,
      count: 1,
      damageFraction: [0, 0.25] as const,
      enchantLevels: { levels: 30, treasure: true },
    }] }],
  };
  const content = { blocks: [], items: [] };
  validateLootTables(c, [table], content, []);
  const files: Files = {};
  lootResources(c, "bedrock", [table], content, [], files);
  const result = JSON.parse(String(files[`${c.id}_BP/loot_tables/rimeweave/equipment.json`]));
  assert.deepEqual(result.pools[0].entries[0].functions, [
    { function: "set_count", count: 1 },
    { function: "set_damage", damage: { min: 0, max: 0.25 } },
    { function: "enchant_with_levels", levels: 30, treasure: true },
  ]);
  assert.throws(() => validateLootTables(c, [{
    id: "invalid", pools: [{ entries: [{ item: "minecraft:bow", damageFraction: [0, 1.1] }] }],
  }], content, []), /Invalid loot damage fraction/);
});

test("native loot tables share independent weighted pools, ranges and references", async () => {
  const c = config(resolve("examples/dungeon"), "fabric");
  const d = await discoverDeclarations(c);
  const content = validateContent(c, d);
  validateLootTables(c, d.lootTables, content, d.entities);
  assert.equal(d.lootTables.length, 3);
  const files: Files = {};
  javaContentResources(c, content, files);
  lootResources(c, "fabric", d.lootTables, content, d.entities, files);
  const get = (name: string) => JSON.parse(String(files[`data/${c.id}/loot_table/${name}.json`]));
  const gems = get("rimeweave/gems");
  assert.deepEqual(gems.pools[0].rolls, { type: "minecraft:uniform", min: 1, max: 2 });
  assert.equal(gems.pools[0].entries[0].weight, 6);
  assert.deepEqual(gems.pools[0].entries[0].functions[0].count, {
    type: "minecraft:uniform",
    min: 1,
    max: 3,
  });
  assert.equal(gems.pools[0].entries[2].type, "minecraft:empty");
  const entity = get("entities/guardian");
  assert.equal(entity.type, "minecraft:entity");
  assert.equal(entity.pools[1].entries[0].value, "winter_dungeon:rimeweave/gems");
  assert.equal(entity.pools[1].conditions[1].condition, "minecraft:killed_by_player");
  assert.equal(get("blocks/relic").type, "minecraft:block");
  assert.throws(
    () =>
      validateLootTables(
        c,
        [
          { id: "a", pools: [{ entries: [{ table: { id: "b", pools: [] } }] }] },
          { id: "b", pools: [{ entries: [{ table: { id: "a", pools: [] } }] }] },
        ],
        { blocks: [], items: [] },
        [],
      ),
    /Cyclic loot table/,
  );
  assert.throws(
    () =>
      validateLootTables(
        c,
        [{ id: "a", pools: [{ entries: [{ item: "minecraft:stick", killedByPlayer: true }] }] }],
        { blocks: [], items: [] },
        [],
      ),
    /requires entity loot/,
  );
  assert.throws(
    () =>
      validateLootTables(
        c,
        [{ id: "a", pools: [{ entries: [{ item: "winter_dungeon:missing" }] }] }],
        { blocks: [], items: [] },
        [],
      ),
    /Unknown registered loot item/,
  );
  const guardian = d.entities.find((e) => e.id === "guardian")!;
  const source = javaEntitySource(guardian, "Guardian", c.id);
  assert.match(source, /LeapAtTargetGoal/);
  assert.match(source, /RWLookAtTargetGoal/);
  assert.match(source, /setCanOpenDoors\(true\)/);
  assert.match(source, /equals\("winter_dungeon:wraith"\)/);
  const summoner = javaEntitySource(
    d.entities.find((entity) => entity.id === "summoner")!,
    "Summoner",
    c.id,
  );
  assert.match(summoner, /RWSummonGoal\(this,"winter_dungeon:wraith",2,2,16,20,100,6,16\)/);
});

test("Bedrock and NetEase package the same dungeon drops, native goals and block geometry", async () => {
  for (const target of ["bedrock", "netease"] as const) {
    const [artifact] = await build(resolve("examples/dungeon"), target, false);
    const files = unzipSync(readFileSync(artifact));
    const bp = target === "bedrock" ? "winter_dungeon_BP/" : "behavior_pack/";
    const rp = target === "bedrock" ? "winter_dungeon_RP/" : "resource_pack/";
    const parse = (path: string) => JSON.parse(strFromU8(files[path]));
    const loot = parse(bp + "loot_tables/entities/guardian.json");
    assert.equal(loot.pools[1].entries[0].name, "loot_tables/rimeweave/gems.json");
    assert.equal(loot.pools[1].conditions[1].condition, "killed_by_player");
    const entity = parse(bp + "entities/guardian.json")["minecraft:entity"];
    assert.equal(entity.components["minecraft:loot"].table, "loot_tables/entities/guardian.json");
    assert.equal(entity.components["minecraft:behavior.open_door"].close_door_after, true);
    assert.equal(
      entity.components["minecraft:behavior.nearest_attackable_target"].entity_types[0].filters
        .any_of[0].value,
      "winter_dungeon_wraith",
    );
    assert.ok(
      Object.values(entity.component_groups).some(
        (group: any) => group["minecraft:behavior.leap_at_target"],
      ),
    );
    const summon = parse(bp + "entities/summoner.json")["minecraft:entity"].components[
      "minecraft:behavior.summon_entity"
    ].summon_choices[0];
    assert.equal(summon.cooldown_time, 5);
    assert.equal(summon.sequence[0].num_entities_spawned, 2);
    const block = parse(
      bp +
        (target === "bedrock" ? "blocks/relic.json" : "netease_blocks/winter_dungeon_relic.json"),
    )["minecraft:block"];
    assert.equal(block.components["minecraft:loot"], "loot_tables/blocks/relic.json");
    if (target === "bedrock")
      assert.equal(block.components["minecraft:geometry"], "geometry.winter_dungeon.relic");
    else {
      assert.equal(
        parse(rp + "blocks.json")["winter_dungeon:relic"].netease_model,
        "winter_dungeon:relic_model",
      );
      assert.equal(
        parse(rp + "models/netease_block/relic.json")["netease:block_geometry"].description
          .textures[0],
        "winter_dungeon_relic",
      );
    }
  }
});

test("assembled multiblocks can be found from any cell in a rotated orientation", () => {
  const structure = defineMultiblock([
    { offset: [0, 0, 0], typeId: "minecraft:stone" },
    { offset: [2, 0, 0], typeId: "winter_machinery:beacon", states: { active: true } },
  ]);
  const origin = { x: 5, y: 64, z: 10 };
  const key = (position: { x: number; y: number; z: number }) =>
    `${position.x},${position.y},${position.z}`;
  const blocks = new Map(
    structure
      .locations(origin, 90)
      .map(({ cell, position }) => [
        key(position),
        { typeId: cell.typeId, position, states: cell.states ?? {} },
      ]),
  );
  const dimension = {
    getBlock: (position: { x: number; y: number; z: number }) => blocks.get(key(position)),
  };
  assert.deepEqual(structure.find(dimension, { x: 5, y: 64, z: 12 }), { origin, rotation: 90 });
  blocks.delete("5,64,10");
  assert.equal(structure.find(dimension, { x: 5, y: 64, z: 12 }), undefined);
});

test("block state variants compile model, shape, light and scheduled tick changes", async () => {
  const c = config(resolve("examples/block-machinery"), "fabric");
  const content = validateContent(c, await discoverDeclarations(c));
  const block = content.blocks.find(value => value.id === "beacon")!;
  const java: Files = {};
  javaContentResources(c, content, java);
  const prefix = "assets/winter_machinery/";
  const states = JSON.parse(String(java[prefix + "blockstates/beacon.json"])).variants;
  assert.notEqual(states["rw_view=v1"].model, states["rw_view=v0"].model);
  assert.deepEqual(
    JSON.parse(String(java[prefix + "models/block/beacon.json"])).elements[0].from,
    [2, 0, 2],
  );
  const source = javaBlockSource(block, "Beacon");
  assert.match(source, /getValue\(STATE_0\),"v1"\)\)return 12/);
  assert.match(source, /scheduleTick\(pos,this,1\)/);
  assert.match(source, /ContentEvents.block\(level,state,pos,"onTick"/);
  const [artifact] = await build(c.root, "bedrock", false);
  const files = unzipSync(readFileSync(artifact));
  const bedrock = JSON.parse(strFromU8(files["winter_machinery_BP/blocks/beacon.json"]))[
    "minecraft:block"
  ];
  assert.deepEqual(bedrock.components["minecraft:tick"], {
    interval_range: [1, 1],
    looping: true,
  });
  const open = bedrock.permutations.find((p: { condition: string }) => p.condition.includes("v1"));
  for (const name of ["closed", "open"]) {
    const model = JSON.parse(strFromU8(files["winter_machinery_RP/models/blocks/" + name + ".geo.json"]));
    const identifier = model["minecraft:geometry"][0].description.identifier;
    assert.ok(bedrock.permutations.some((variant: {components: Record<string, string>}) =>
      variant.components["minecraft:geometry"] === identifier));
  }
  assert.equal(
    open.components["minecraft:geometry"],
    "geometry.winter_machinery.open",
  );
  assert.equal(open.components["minecraft:light_emission"], 12);
  assert.deepEqual(
    open.components["minecraft:collision_box"].size,
    [12, 14, 12],
  );
  assert.match(strFromU8(files["winter_machinery_BP/scripts/main.js"]), /redstonePower/);
});

test("custom entities compile native riding and custom goal gates", async () => {
  const [artifact] = await build(resolve("examples/custom-entity"), "bedrock", false);
  const files = unzipSync(readFileSync(artifact));
  const parse = (path: string) => JSON.parse(strFromU8(files["custom_entity_BP/" + path]));
  const scout = parse("entities/scout.json")["minecraft:entity"];
  assert.equal(scout.description.properties["custom_entity:rw_goal_approach"].default, false);
  assert.ok(scout.components["minecraft:environment_sensor"]);
  const mount = parse("entities/mount.json")["minecraft:entity"];
  assert.deepEqual(mount.components["minecraft:rideable"].seats[0].position, [0, 0.95, 0]);
  assert.ok(mount.components["minecraft:input_ground_controlled"]);
});

test("machines compile redstone and versioned storage", async () => {
  const artifacts = await build(resolve("examples/block-machinery"), "bedrock", false);
  assert.equal(artifacts.length, 5);
  for (const artifact of artifacts) {
    const files = unzipSync(readFileSync(artifact));
    const prefix = "winter_machinery_BP/";
    const parse = (path: string) => JSON.parse(strFromU8(files[prefix + path]));
    const block = parse("blocks/frost_switch.json")["minecraft:block"];
    assert.equal(block.permutations[1].components["minecraft:redstone_producer"].power, 15);
    const cache = parse("blocks/supply_cache.json")["minecraft:block"];
    assert.ok(files[prefix + "loot_tables/rimeweave/supplies.json"]);
    const manifest = parse("manifest.json");
    const engine = manifest.header.min_engine_version;
    assert.ok(artifact.endsWith("-mc" + engine.join(".") + "-bedrock.mcaddon"));
    assert.deepEqual(JSON.parse(strFromU8(files["winter_machinery_RP/manifest.json"])).header.min_engine_version, engine);
    if (engine[1] === 26 && engine[2] >= 50) {
      assert.equal(cache.components["minecraft:block_entity"].container.slot_count, 27);
      assert.equal(files[prefix + "entities/rw_storage_supply_cache.json"], undefined);
      const server = manifest.dependencies.find((d: { module_name?: string }) => d.module_name === "@minecraft/server");
      assert.equal(server.version, engine[2] >= 70 ? "2.12.0" : "2.10.0");
    } else {
      assert.equal(files[prefix + "entities/rw_storage_supply_cache.json"], undefined);
      assert.match(strFromU8(files[prefix + "scripts/main.js"]), /structureManager\.createFromWorld/);
    }
  }
});
