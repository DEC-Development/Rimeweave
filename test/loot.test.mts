import assert from "node:assert/strict";
import test from "node:test";
import type { Files } from "../lib/build/artifacts.mts";
import { validateLootTables } from "../lib/compiler/loot/validate.mts";
import { lootResources } from "../lib/platforms/loot.mts";
import type { Config } from "../lib/project/types.mts";
import type { Target } from "../sdk/index.mts";
import { defineLootTable, type LootConditions, type LootItemFunction } from "../sdk/loot.mts";

const config: Config = { id: "sample", root: "", entry: "", name: "Sample", version: "1.0.0", targets: [] };
const content = { blocks: [], items: [] };

function compile(target: Target, conditions: LootConditions = {}, extra: LootItemFunction[] = []) {
  const table = defineLootTable({
    id: "equipment",
    context: "entity",
    pools: [{
      lootingChance: { chance: 0.25, multiplier: 0.125 },
      ...conditions,
      entries: [{
        item: "sample_test:equipment",
        killedByEntity: "sample_test:attacker",
        onFire: true,
        damageFraction: [0.1, 0.5],
        enchantLevels: { levels: [5, 30], treasure: true },
        functions: [
          { kind: "looting", count: [0, 1] },
          { kind: "setCount", count: 2 },
          { kind: "enchantRandomly" },
          { kind: "specificEnchantments", enchantments: [{ id: "minecraft:soul_speed", level: [1, 3] }] },
          ...extra,
        ],
      }],
    }],
  });
  const files: Files = {};
  validateLootTables(config, [table], content, []);
  lootResources(config, target, [table], content, [], files);
  return JSON.parse(String(Object.values(files)[0])).pools[0];
}

test("Bedrock loot emits ordered functions and native difficulty and entity conditions", () => {
  const pool = compile("bedrock", {
    difficultyChance: { default: 5, peaceful: 0, hard: 6 },
    regionalDifficultyChance: 0,
    killedByPlayerOrPets: true,
  }, [{ kind: "enchantRandomGear", chance: 0.5 }, { kind: "setData", data: 2 }]);
  assert.deepEqual(pool.conditions, [
    { condition: "killed_by_player_or_pets" },
    { condition: "random_chance_with_looting", chance: 0.25, looting_multiplier: 0.125 },
    { condition: "random_difficulty_chance", default_chance: 5, peaceful: 0, hard: 6 },
    { condition: "random_regional_difficulty_chance", max_chance: 0 },
  ]);
  assert.deepEqual(pool.entries[0].conditions, [
    { condition: "killed_by_entity", entity_type: "sample_test:attacker" },
    { condition: "entity_properties", entity: "this", properties: { on_fire: true } },
  ]);
  assert.deepEqual(pool.entries[0].functions, [
    { function: "set_damage", damage: { min: 0.1, max: 0.5 } },
    { function: "enchant_with_levels", levels: { min: 5, max: 30 }, treasure: true },
    { function: "looting_enchant", count: { min: 0, max: 1 } },
    { function: "set_count", count: 2 },
    { function: "enchant_randomly" },
    { function: "specific_enchants", enchants: [{ id: "soul_speed", level: [1, 3] }] },
    { function: "enchant_random_gear", chance: 0.5 },
    { function: "set_data", data: 2 },
  ]);
});

test("Java loot compiles equivalent predicates, durability and enchantments", () => {
  const pool = compile("fabric");
  const uniform = (min: number, max: number) => ({ type: "minecraft:uniform", min, max });
  assert.deepEqual(pool.conditions, [{
    condition: "minecraft:random_chance_with_enchanted_bonus",
    enchantment: "minecraft:looting",
    unenchanted_chance: 0.25,
    enchanted_chance: { type: "minecraft:linear", base: 0.375, per_level_above_first: 0.125 },
  }]);
  assert.deepEqual(pool.entries[0].conditions, [
    { condition: "minecraft:entity_properties", entity: "attacker", predicate: { type: "sample_test:attacker" } },
    { condition: "minecraft:entity_properties", entity: "this", predicate: { flags: { is_on_fire: true } } },
  ]);
  assert.deepEqual(pool.entries[0].functions, [
    { function: "minecraft:set_damage", damage: uniform(0.1, 0.5) },
    { function: "minecraft:enchant_with_levels", levels: uniform(5, 30), options: "#minecraft:on_random_loot" },
    { function: "minecraft:enchanted_count_increase", enchantment: "minecraft:looting", count: uniform(0, 1) },
    { function: "minecraft:set_count", count: 2 },
    { function: "minecraft:enchant_randomly", options: "#minecraft:on_random_loot" },
    { function: "minecraft:set_enchantments", enchantments: { "minecraft:soul_speed": uniform(1, 3) } },
  ]);
  assert.throws(() => compile("fabric", { difficultyChance: { default: 0.5 } }), /equipment: difficultyChance.*fabric/);
});

test("loot validation rejects invalid difficulty, probability and enchantment level", () => {
  assert.throws(() => compile("bedrock", { difficultyChance: { default: -1 } }), /Invalid loot difficulty chance/);
  assert.throws(() => compile("bedrock", { regionalDifficultyChance: 1.5 }), /Invalid loot probability/);
  assert.throws(() => compile("bedrock", {}, [
    { kind: "specificEnchantments", enchantments: [{ id: "sample_test:enchantment", level: 0 }] },
  ]), /Invalid loot enchantment level/);
});
