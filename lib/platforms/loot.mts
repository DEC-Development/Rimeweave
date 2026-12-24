import type {
  LootConditions,
  LootContext,
  LootRange,
  LootTableDefinition,
} from "../../sdk/loot.mts";
import type { EntityPlan } from "../../sdk/entity-plan.mts";
import type { ContentDefinitions } from "../compiler/content.mts";
import type { Files } from "../build/artifacts.mts";
import type { Config } from "../project/types.mts";
import type { Target } from "../../sdk/index.mts";

export function lootResources(
  c: Config,
  target: Target,
  tables: readonly LootTableDefinition[],
  content: ContentDefinitions,
  entities: EntityPlan[],
  files: Files,
) {
  const java = target === "fabric" || target === "neoforge" || target==="forge";
  const prefix = java
    ? `data/${c.id}/loot_table/`
    : target === "bedrock"
      ? `${c.id}_BP/loot_tables/`
      : "behavior_pack/loot_tables/";
  const type = (name: string) => (java ? "minecraft:" + name : name);
  const range = (value: LootRange) =>
    typeof value === "number"
      ? value
      : { ...(java ? { type: "minecraft:uniform" } : {}), min: value[0], max: value[1] };
  function conditions(value: LootConditions) {
    return [
      ...(value.chance === undefined
        ? []
        : [{ condition: type("random_chance"), chance: value.chance }]),
      ...(value.killedByPlayer ? [{ condition: type("killed_by_player") }] : []),
    ];
  }
  function write(path: string, table: LootTableDefinition, context: LootContext) {
    const pools = table.pools.map((pool) => ({
      rolls: range(pool.rolls ?? 1),
      conditions: conditions(pool),
      entries: pool.entries.map((entry) => {
        const functions = "item" in entry ? [
          ...(entry.count !== undefined ? [{ function: type("set_count"), count: range(entry.count) }] : []),
          ...(!java && entry.damageFraction !== undefined ? [{ function: "set_damage", damage: range(entry.damageFraction) }] : []),
          ...(!java && entry.enchantLevels ? [{ function: "enchant_with_levels", levels: range(entry.enchantLevels.levels), treasure: entry.enchantLevels.treasure }] : []),
        ] : [];
        return {
        ...("item" in entry
          ? {
              type: type("item"),
              name: typeof entry.item === "string" ? entry.item : c.id + ":" + entry.item.id,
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
        conditions: conditions(entry),
      }; }),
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
}
