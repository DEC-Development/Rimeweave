import type {
  LootConditions,
  LootContext,
  LootItemFunction,
  LootRange,
  LootTableDefinition,
} from "../../sdk/loot.mts";
import type { EntityPlan } from "../../sdk/entity-plan.mts";
import type { ContentDefinitions } from "../compiler/content.mts";
import type { Files } from "../build/artifacts.mts";
import type { Config } from "../project/types.mts";
import type { Target } from "../../sdk/index.mts";
import { fabric1211ItemFallbacks, java1211 } from "./java/versions/1.21.1.mts";
import { compound } from "./structures/nbt-tags.mts";
import { readBedrock } from "./structures/nbt-codec.mts";
import { bedrockItemId } from "./bedrock/content/vanilla-ids.mts";

// Existing Bedrock containers keep the path stored in their NBT. Only supply paths
// that have a corresponding declared table, leaving vanilla loot references alone.
function structureLoot(files: Files, root: string) {
  const marker = Buffer.from("\x08\x09\x00LootTable");
  for (const [path, data] of Object.entries(files)) {
    if (!path.startsWith(root + "structures/") || !path.endsWith(".mcstructure") || typeof data === "string") continue;
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    if (!bytes.includes(marker)) continue;
    const source = readBedrock(bytes, []);
    const palette = compound(compound(source.structure).palette).default;
    const positions = palette && compound(palette).block_position_data;
    if (!positions) continue;
    for (const value of Object.values(compound(positions))) {
      const entity = compound(value).block_entity_data;
      const table = entity && compound(entity).LootTable;
      if (table?.type !== 8 || !/^loot_tables\/(?:chests|entities)\/[a-z0-9_/]+\.json$/.test(table.value)) continue;
      const id = table.value.slice("loot_tables/".length, -5).replaceAll("/", "_");
      const declared = files[root + "loot_tables/rimeweave/l_" + id + ".json"];
      if (declared) files[root + table.value] ??= declared;
    }
  }
}

export function lootResources(
  c: Config,
  target: Target,
  tables: readonly LootTableDefinition[],
  content: ContentDefinitions,
  entities: EntityPlan[],
  files: Files,
) {
  const java = target === "fabric" || target === "neoforge" || target === "forge";
  const prefix = java
    ? `data/${c.id}/loot_table/`
    : target === "bedrock"
      ? `${c.id}_BP/loot_tables/`
      : "behavior_pack/loot_tables/";
  const useFabric1211Items = target === "fabric" && (c.resolvedMinecraft ?? java1211.minecraft) === java1211.minecraft;
  const item = (id: string) => target === "bedrock" ? bedrockItemId(id)
    : useFabric1211Items ? fabric1211ItemFallbacks[id] ?? id : id;
  const type = (name: string) => (java ? "minecraft:" + name : name);
  const range = (value: LootRange) =>
    typeof value === "number"
      ? value
      : { ...(java ? { type: "minecraft:uniform" } : {}), min: value[0], max: value[1] };
  const setCount = (count: LootRange) => ({ function: type("set_count"), count: range(count) });

  function write(path: string, table: LootTableDefinition, context: LootContext) {
    function unsupported(field: string): never {
      throw Error(`Loot table ${table.id}: ${field} has no native equivalent on ${target}`);
    }

    function conditions(value: LootConditions) {
      const result: object[] = [];
      if (value.chance !== undefined)
        result.push({ condition: type("random_chance"), chance: value.chance });
      if (value.killedByPlayer) result.push({ condition: type("killed_by_player") });
      if (value.killedByEntity) {
        result.push(java
          ? { condition: "minecraft:entity_properties", entity: "attacker", predicate: { type: value.killedByEntity } }
          : { condition: "killed_by_entity", entity_type: value.killedByEntity });
      }
      if (value.killedByPlayerOrPets) {
        if (java) unsupported("killedByPlayerOrPets");
        result.push({ condition: "killed_by_player_or_pets" });
      }
      if (value.onFire !== undefined) {
        result.push(java
          ? { condition: "minecraft:entity_properties", entity: "this", predicate: { flags: { is_on_fire: value.onFire } } }
          : { condition: "entity_properties", entity: "this", properties: { on_fire: value.onFire } });
      }
      if (value.lootingChance) {
        const { chance, multiplier } = value.lootingChance;
        result.push(java
          ? {
              condition: "minecraft:random_chance_with_enchanted_bonus",
              enchantment: "minecraft:looting",
              unenchanted_chance: chance,
              enchanted_chance: {
                type: "minecraft:linear",
                base: chance + multiplier,
                per_level_above_first: multiplier,
              },
            }
          : { condition: "random_chance_with_looting", chance, looting_multiplier: multiplier });
      }
      if (value.difficultyChance) {
        if (java) unsupported("difficultyChance");
        const { default: defaultChance, peaceful, easy, normal, hard } = value.difficultyChance;
        result.push({ condition: "random_difficulty_chance", default_chance: defaultChance, peaceful, easy, normal, hard });
      }
      if (value.regionalDifficultyChance !== undefined) {
        if (java) unsupported("regionalDifficultyChance");
        result.push({ condition: "random_regional_difficulty_chance", max_chance: value.regionalDifficultyChance });
      }
      return result;
    }

    function itemFunction(effect: LootItemFunction) {
      switch (effect.kind) {
        case "setCount":
          return setCount(effect.count);
        case "looting":
          return java
            ? { function: "minecraft:enchanted_count_increase", enchantment: "minecraft:looting", count: range(effect.count) }
            : { function: "looting_enchant", count: range(effect.count) };
        case "setData":
          if (java) unsupported(effect.kind);
          return { function: "set_data", data: effect.data };
        case "enchantRandomly":
          return java
            ? { function: "minecraft:enchant_randomly", options: "#minecraft:on_random_loot" }
            : { function: "enchant_randomly" };
        case "furnaceSmelt":
          return { function: type("furnace_smelt"), ...(effect.conditions ? { conditions: conditions(effect.conditions) } : {}) };
        case "setLore":
          return { function: type("set_lore"), lore: effect.lore, ...(java ? { mode: "replace_all" } : {}) };
        case "randomAuxValue":
          return java ? undefined : { function: "random_aux_value", values: range(effect.values) };
        case "explorationMap":
          return java
            ? { function: "minecraft:exploration_map", destination: effect.javaDestination, decoration: effect.javaDecoration }
            : { function: "exploration_map", destination: effect.bedrockDestination };
        case "enchantRandomGear":
          if (java) unsupported(effect.kind);
          return { function: "enchant_random_gear", chance: effect.chance };
        case "specificEnchantments":
          return java
            ? {
                function: "minecraft:set_enchantments",
                enchantments: Object.fromEntries(effect.enchantments.map(({ id, level }) => [id, range(level)])),
              }
            : {
                function: "specific_enchants",
                enchants: effect.enchantments.map(({ id, level }) => ({ id: id.replace(/^minecraft:/, ""), level })),
              };
      }
    }

    const pools = table.pools.map((pool) => ({
      ...(!java && pool.tiers ? {
        tiers: {
          initial_range: pool.tiers.initialRange,
          bonus_rolls: pool.tiers.bonusRolls,
          bonus_chance: pool.tiers.bonusChance,
        },
      } : { rolls: range(pool.rolls ?? 1) }),
      conditions: [...conditions(pool), ...(!java && pool.bedrockConditions ? conditions(pool.bedrockConditions) : [])],
      entries: pool.entries.map((entry) => {
        const functions = "item" in entry ? [
          ...(entry.count !== undefined ? [setCount(entry.count)] : []),
          ...(entry.damageFraction !== undefined ? [{ function: type("set_damage"), damage: range(entry.damageFraction) }] : []),
          ...(entry.enchantLevels ? [{
            function: type("enchant_with_levels"),
            levels: range(entry.enchantLevels.levels),
            ...(java
              ? { options: entry.enchantLevels.treasure ? "#minecraft:on_random_loot" : "#minecraft:in_enchanting_table" }
              : { treasure: entry.enchantLevels.treasure }),
          }] : []),
          ...(entry.functions ?? []).map(itemFunction).filter(effect => effect !== undefined),
        ] : [];
        return {
          ...("item" in entry
            ? {
                type: type("item"),
                name: typeof entry.item === "string" ? item(entry.item) : c.id + ":" + entry.item.id,
                ...(functions.length ? { functions } : {}),
              }
            : "table" in entry
              ? {
                  type: type("loot_table"),
                  ...(java
                    ? { value: `${c.id}:rimeweave/${entry.table.id}` }
                    : { name: `loot_tables/rimeweave/${entry.table.id}.json` }),
                }
              : { type: type("empty") }),
          weight: entry.weight ?? 1,
          quality: entry.quality,
          conditions: conditions(entry),
        };
      }),
    }));
    if (Object.hasOwn(files, prefix + path + ".json"))
      throw Error("Duplicate loot resource: " + path);
    files[prefix + path + ".json"] = JSON.stringify(
      { ...(java ? { type: type(context) } : {}), pools },
      null,
      2,
    );
  }
  for (const table of tables) write("rimeweave/" + table.id, table, table.context ?? "generic");
  for (const block of content.blocks)
    if (block.loot) write("blocks/" + block.id, block.loot, "block");
  for (const entity of entities)
    if (entity.loot) write("entities/" + entity.id, entity.loot, "entity");
  if (target === "bedrock") structureLoot(files, `${c.id}_BP/`);
}
