import type { SpawnDefinition, SpawnRule } from "../../../../sdk/spawning.mts";
import type { Files } from "../../../build/artifacts.mts";
import { biomeFilters } from "../worldgen/biome-filter.mts";

function range([min, max]: readonly [number, number]) {
  return { min, max };
}

function condition(namespace: string, rule: SpawnRule) {
  const result: Record<string, unknown> = {
    // The shared lowering reads the predicate source without calling it.
    "minecraft:biome_filter": biomeFilters(rule.biomes),
    "minecraft:weight": { default: rule.weight },
  };
  if (rule.surface) result["minecraft:spawns_on_surface"] = {};
  if (rule.underground) result["minecraft:spawns_underground"] = {};
  if (rule.water) result["minecraft:spawns_underwater"] = {};
  if (rule.lava) result["minecraft:spawns_lava"] = {};
  if (rule.light) result["minecraft:brightness_filter"] = {
    ...range(rule.light.range),
    ...(rule.light.weatherAdjusted === undefined ? {} : { adjust_for_weather: rule.light.weatherAdjusted }),
  };
  if (rule.difficulty) result["minecraft:difficulty_filter"] = { min: rule.difficulty[0], max: rule.difficulty[1] };
  if (rule.height) result["minecraft:height_filter"] = range(rule.height);
  if (rule.distance) result["minecraft:distance_filter"] = range(rule.distance);
  if (rule.density) result["minecraft:density_limit"] = rule.density;
  if (rule.herd) result["minecraft:herd"] = {
    min_size: rule.herd.size[0], max_size: rule.herd.size[1],
    ...(rule.herd.adults === undefined ? {} : { event: "minecraft:entity_born", event_skip_count: rule.herd.adults }),
  };
  if (rule.variants) result["minecraft:permute_type"] = rule.variants.map(({ weight, entity }) => ({
    weight, ...(entity ? { entity_type: typeof entity === "string" ? entity === "minecraft:zombie_villager" ? "minecraft:zombie_villager_v2" : entity : `${namespace}:${entity.id}` } : {}),
  }));
  if (rule.excludedFloor) result["minecraft:spawns_on_block_prevented_filter"] = rule.excludedFloor.map(block => typeof block === "string" ? block : `${namespace}:${block.id}`);
  return result;
}

export function addBedrockSpawning(output: Files, prefix: string, namespace: string, definitions: readonly SpawnDefinition[]) {
  for (const { entity, population, rules } of definitions) {
    const id = typeof entity === "string" ? entity.slice("minecraft:".length) : entity.id;
    if (!/^[a-z0-9_.-]+$/.test(id)) throw Error(`Invalid spawn entity ID: ${id}`);
    const path = `${prefix}spawn_rules/${id}.json`;
    if (Object.hasOwn(output, path)) throw Error(`Duplicate spawn rule: ${path}`);
    output[path] = JSON.stringify({
      format_version: "1.8.0",
      "minecraft:spawn_rules": {
        description: { identifier: typeof entity === "string" ? entity : `${namespace}:${id}`, population_control: population === "aquatic" ? "water_animal" : population },
        conditions: rules.map(rule => condition(namespace, rule)),
      },
    }, null, 2);
  }
}
