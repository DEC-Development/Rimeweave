import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import type { BiomeFilter, WorldgenDefinition } from "../sdk/worldgen/vanilla.mts";
import { blockRef } from "../sdk/resource.mts";
import type { Files } from "../lib/build/artifacts.mts";
import { convertMcstructure } from "../lib/platforms/java/structure-nbt.mts";
import { compileJavaWorldgen } from "../lib/platforms/java/worldgen/vanilla-worldgen.mts";

function nbt(littleEndian: boolean) {
  const int = (value: number) => {
    const buffer = Buffer.alloc(4);
    if (littleEndian) buffer.writeInt32LE(value);
    else buffer.writeInt32BE(value);
    return buffer;
  };
  const string = (value: string) => {
    const size = Buffer.alloc(2);
    if (littleEndian) size.writeUInt16LE(Buffer.byteLength(value));
    else size.writeUInt16BE(Buffer.byteLength(value));
    return Buffer.concat([size, Buffer.from(value)]);
  };
  const byte = (value: number) => Buffer.from([value]);
  const tag = (type: number, name: string, value: Buffer) => Buffer.concat([byte(type), string(name), value]);
  const compound = (...values: Buffer[]) => Buffer.concat([...values, byte(0)]);
  const list = (type: number, ...values: Buffer[]) => Buffer.concat([byte(type), int(values.length), ...values]);
  return { int, string, byte, tag, compound, list };
}

function fixture() {
  const { int, string, tag, compound, list } = nbt(true);
  const state = (name: string, ...states: Buffer[]) => compound(tag(8, "name", string(name)), tag(10, "states", compound(...states)));
  return tag(10, "", compound(tag(9, "size", list(3, int(1), int(1), int(3))), tag(10, "structure", compound(
    tag(9, "block_indices", list(9, list(3, int(0), int(-1), int(1)), list(3, int(-1), int(-1), int(-1)))),
    tag(9, "entities", list(10)),
    tag(10, "palette", compound(tag(10, "default", compound(
      tag(9, "block_palette", list(10, state("minecraft:air"), state("minecraft:jigsaw", tag(3, "facing_direction", int(2))))),
      tag(10, "block_position_data", compound(tag(10, "2", compound(tag(10, "block_entity_data", compound(
        tag(8, "id", string("Jigsaw")), tag(8, "name", string("entry")), tag(8, "target", string("room")),
        tag(8, "target_pool", string("rooms/entry")), tag(8, "final_state", string("minecraft:stonebrick")),
      )))))),
    )))),
  ))));
}

test("Bedrock templates retain explicit air, sparse coordinates and Java jigsaw data", () => {
  const { int, string, tag, compound, list } = nbt(false);
  const expected = tag(10, "", compound(
    tag(3, "DataVersion", int(3955)), tag(9, "size", list(3, int(1), int(1), int(3))),
    tag(9, "palette", list(10, compound(tag(8, "Name", string("minecraft:air"))), compound(
      tag(8, "Name", string("minecraft:jigsaw")), tag(10, "Properties", compound(tag(8, "orientation", string("north_up")))),
    ))),
    tag(9, "blocks", list(10, compound(tag(9, "pos", list(3, int(0), int(0), int(0))), tag(3, "state", int(0))), compound(
      tag(9, "pos", list(3, int(0), int(0), int(2))), tag(3, "state", int(1)), tag(10, "nbt", compound(
        tag(8, "id", string("minecraft:jigsaw")), tag(8, "name", string("pow:entry")), tag(8, "target", string("pow:room")),
        tag(8, "pool", string("pow:rooms/entry")), tag(8, "final_state", string("minecraft:stone_bricks")),
        tag(8, "joint", string("rollable")), tag(3, "selection_priority", int(0)), tag(3, "placement_priority", int(0)),
      )),
    ))),
    tag(9, "entities", list(10)),
  ));
  assert.deepEqual(gunzipSync(convertMcstructure(fixture(), "pow")), expected);
});

const biomes: BiomeFilter = biome => (biome.forest && !biome.frozen) || biome.lushCaves;
const part = { template: "hut", radius: 2, grounded: true };
const choice = { id: "huts", features: [part, { template: "rooms/entry", radius: 0, grounded: false }] };
const processor = { id: "wear", groups: [[["minecraft:stone", "minecraft:cobblestone", 0.2]], [["minecraft:cobblestone", "minecraft:mossy_cobblestone", 0.5]]] } as const;
const fallback = { id: "rooms/end", elements: [{ template: "rooms/entry" }] };
const pool = { id: "rooms/entry", fallback, elements: [{ template: "rooms/entry", weight: 2, followTerrain: true, processor }] };
const definition: WorldgenDefinition = {
  surfaceFeatures: [{ id: "shrub", block: blockRef("shrub"), biomes, attempts: 2, chance: 12.5, replace: ["minecraft:air"], ground: ["minecraft:grass_block"], scatter: { attempts: 3, chance: 70, horizontalRange: [-2, 4] } }],
  oreFeatures: [{ id: "vein", block: blockRef("ore"), biomes, attempts: 1.25, size: 8, height: [-42, 5], replaces: ["minecraft:stone", "minecraft:deepslate"] }],
  undergroundFeatures: [{ block: blockRef("cave_flower"), biomes, attempts: 10, height: [-55, 10], ground: ["minecraft:clay"] }],
  structureFeatures: [part], structureChoices: [choice], structureProcessors: [processor], templatePools: [pool, fallback],
  structureRules: [
    { id: "hut_surface", target: { ...choice }, biomes, chance: 5, kind: "surface" },
    { id: "hut_fixed", target: part, biomes, chance: 10, kind: "fixed", height: [10, 30] },
    { id: "hut_below", target: part, biomes, chance: 20, kind: "underground", height: [-40, -10], ceilingOffset: 12 },
  ],
  structureStarts: [{ id: "settlement", biomes, phase: "terrain", pool, depth: 4, height: [-10, 15], terrain: "blend", surface: true, padding: [3, 5], maxDistance: 64 }],
  structureSets: [{ id: "settlement", spacing: 40, separation: 20, salt: 94 }],
};

test("all three Java loaders share worldgen resources and attach features through their loader", t => {
  const root = mkdtempSync(join(tmpdir(), "rimeweave-java-worldgen-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [folder, name] of [["rooms", "entry"], ["mystructure", "hut"]]) {
    mkdirSync(join(root, "assets", "structures", folder), { recursive: true });
    writeFileSync(join(root, "assets", "structures", folder, name + ".mcstructure"), fixture());
  }
  const outputs = new Map<string, Files>();
  for (const loader of ["fabric", "forge", "neoforge"] as const) {
    const files: Files = {};
    outputs.set(loader, files);
    const source = compileJavaWorldgen({ id: "pow", root }, loader, definition, files);
    assert.ok(source);
    assert.match(source, /class PlantFeature extends Feature<Plant>/);
    assert.match(source, /class TemplateFeature extends Feature<Template>/);
    const json = (path: string) => JSON.parse(String(files[`data/pow/${path}.json`]));
    const worldgen = (path: string) => json("worldgen/" + path);
    const tag = json("tags/worldgen/biome/worldgen/shrub").values;
    assert.ok(tag.includes("minecraft:forest") && tag.includes("minecraft:lush_caves"));
    assert.ok(!tag.includes("minecraft:snowy_taiga") && !tag.includes("minecraft:nether_wastes"));
    assert.deepEqual(worldgen("configured_feature/shrub").config.scatter, { attempts: 3, chance: 70, min: -2, max: 4 });
    assert.deepEqual(worldgen("configured_feature/vein").config.targets.map((target: { target: { block: string } }) => target.target.block), ["minecraft:stone", "minecraft:deepslate"]);
    assert.equal(worldgen("placed_feature/vein").placement[0].count.distribution[1].weight, 250000);
    assert.equal(worldgen("configured_feature/cave_flower").config.min_y, -55);
    assert.deepEqual(worldgen("configured_feature/hut_surface").config.templates.map((entry: { location: string }) => entry.location), ["pow:mystructure/hut", "pow:rooms/entry"]);
    assert.equal(worldgen("placed_feature/hut_fixed").placement[1].height.max_inclusive.absolute, 30);
    assert.equal(worldgen("configured_feature/hut_below").config.ceiling_offset, 12);
    assert.equal(worldgen("processor_list/wear").processors[1].rules[0].output_state.Name, "minecraft:mossy_cobblestone");
    assert.deepEqual(worldgen("template_pool/rooms/entry").elements[0], { weight: 2, element: { element_type: "minecraft:single_pool_element", location: "pow:rooms/entry", processors: "pow:wear", projection: "terrain_matching" } });
    assert.equal(worldgen("template_pool/rooms/entry").fallback, "pow:rooms/end");
    assert.equal(worldgen("structure/settlement").step, "raw_generation");
    assert.deepEqual(worldgen("structure/settlement").dimension_padding, { bottom: 3, top: 5 });
    assert.equal(worldgen("structure_set/settlement").structures[0].structure, "pow:settlement");
    assert.ok(Buffer.isBuffer(files["data/pow/structure/rooms/entry.nbt"]));
    assert.ok(Buffer.isBuffer(files["data/pow/structure/mystructure/hut.nbt"]));
    if (loader === "fabric") {
      assert.equal(source.match(/BiomeModifications.addFeature/g)?.length, 6);
      assert.match(source, /ResourceLocation.parse\("pow:worldgen\/shrub"\)/);
    } else {
      assert.deepEqual(json(`${loader}/biome_modifier/vein`), { type: `${loader}:add_features`, biomes: "#pow:worldgen/vein", features: "pow:vein", step: "underground_ores" });
      assert.doesNotMatch(source, /BiomeModifications/);
    }
  }
  for (const loader of ["forge", "neoforge"]) {
    const shared = Object.fromEntries(Object.entries(outputs.get(loader)!).filter(([name]) => !name.includes("/biome_modifier/")));
    assert.deepEqual(shared, outputs.get("fabric"));
  }
});
