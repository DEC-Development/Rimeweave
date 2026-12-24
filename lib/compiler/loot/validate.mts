import { lootTableId } from "../../../sdk/loot.mts";
import type {
  LootConditions,
  LootContext,
  LootRange,
  LootTableDefinition,
} from "../../../sdk/loot.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { ContentDefinitions } from "../content.mts";
import type { Config } from "../../project/types.mts";


const validItem = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;

function validateRange(value: LootRange, label: string) {
  const numbers = typeof value === "number" ? [value, value] : value;
  if (
    !Array.isArray(numbers) ||
    numbers.length !== 2 ||
    numbers.some((n) => !Number.isInteger(n) || n < 0 || n > 32767) ||
    numbers[0] > numbers[1]
  )
    throw Error("Invalid loot range: " + label);
}

function validateConditions(value: LootConditions, context: LootContext, label: string) {
  if (
    value.chance !== undefined &&
    (!Number.isFinite(value.chance) || value.chance < 0 || value.chance > 1)
  )
    throw Error("Invalid loot probability: " + label);
  if (value.killedByPlayer !== undefined && (value.killedByPlayer !== true || context !== "entity"))
    throw Error("Player kill condition requires entity loot: " + label);
}

export function validateLootTables(
  c: Config,
  tables: readonly LootTableDefinition[],
  content: ContentDefinitions,
  entities: EntityPlan[],
) {
  const byId = new Map<string, LootTableDefinition>();
  const localItems = new Set(
    [...content.items, ...content.blocks].map((item) => c.id + ":" + item.id),
  );
  for (const table of tables) {
    if (!table || typeof table.id !== "string" || !lootTableId.test(table.id) || byId.has(table.id))
      throw Error("Invalid or duplicate loot table: " + table?.id);
    if (
      !Array.isArray(table.pools) ||
      !["generic", "entity", "block", "chest"].includes(table.context ?? "generic")
    )
      throw Error("Invalid loot table: " + table.id);
    byId.set(table.id, table);
  }
  const done = new Set<string>();
  const visiting = new Set<string>();
  function validate(table: LootTableDefinition) {
    if (visiting.has(table.id)) throw Error("Cyclic loot table: " + table.id);
    if (done.has(table.id)) return;
    visiting.add(table.id);
    const context = table.context ?? "generic";
    for (const pool of table.pools) {
      validateRange(pool.rolls ?? 1, table.id);
      validateConditions(pool, context, table.id);
      if (!Array.isArray(pool.entries) || !pool.entries.length)
        throw Error("Empty loot pool: " + table.id);
      for (const entry of pool.entries) {
        validateConditions(entry, context, table.id);
        const weight = entry.weight ?? 1;
        if (!Number.isInteger(weight) || weight < 1 || weight > 32767)
          throw Error("Invalid loot weight: " + table.id);
        if (Number("item" in entry) + Number("table" in entry) + Number("empty" in entry) !== 1)
          throw Error("Invalid loot entry: " + table.id);
        if ("item" in entry) {
          const item = typeof entry.item === "object" ? c.id + ":" + entry.item.id : entry.item;
          if (typeof item !== "string" || !validItem.test(item))
            throw Error("Invalid loot item: " + item);
          if (item.startsWith(c.id + ":") && !localItems.has(item))
            throw Error("Unknown registered loot item: " + item);
          validateRange(entry.count ?? 1, table.id);
          if (entry.damageFraction !== undefined) {
            const values = typeof entry.damageFraction === "number" ? [entry.damageFraction, entry.damageFraction] : entry.damageFraction;
            if (!Array.isArray(values) || values.length !== 2 || values.some(value => !Number.isFinite(value) || value < 0 || value > 1) || values[0] > values[1])
              throw Error("Invalid loot damage fraction: " + table.id);
          }
          if (entry.enchantLevels) {
            validateRange(entry.enchantLevels.levels, table.id);
            if (typeof entry.enchantLevels.treasure !== "boolean") throw Error("Invalid loot treasure setting: " + table.id);
          }
        } else if ("table" in entry) {
          const child = byId.get(entry.table.id);
          if (!child || ((child.context ?? "generic") !== "generic" && child.context !== context))
            throw Error("Unknown or incompatible loot table: " + entry.table.id);
          validate(child);
        } else if (entry.empty !== true) throw Error("Invalid empty loot entry: " + table.id);
      }
    }
    visiting.delete(table.id);
    done.add(table.id);
  }
  for (const table of tables) validate(table);

  function bound(table: LootTableDefinition, context: LootContext) {
    const registered = byId.get(table.id);
    if (
      !registered ||
      (registered !== table && JSON.stringify(registered) !== JSON.stringify(table)) ||
      ((registered.context ?? "generic") !== "generic" && registered.context !== context)
    )
      throw Error("Unregistered or incompatible loot table: " + table.id);
    return registered;
  }
  for (const block of content.blocks) {
    if (block.loot) bound(block.loot, "block");
    for (const variant of block.variants ?? []) if (variant.loot) bound(variant.loot, "block");
    if(block.container?.loot)bound(block.container.loot,"chest");
  }
  for (const entity of entities) {
    if (entity.loot) bound(entity.loot, "entity");
    if (entity.equipment) bound(entity.equipment.table, "entity");
  }
}
