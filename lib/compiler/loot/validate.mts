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

function validateProbability(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0 || value > 1)
    throw Error("Invalid loot probability: " + label);
}

function validateConditions(value: LootConditions, context: LootContext, label: string) {
  if (value.chance !== undefined) validateProbability(value.chance, label);
  if (value.killedByPlayer !== undefined && (value.killedByPlayer !== true || context !== "entity"))
    throw Error("Player kill condition requires entity loot: " + label);
  if (value.killedByPlayerOrPets !== undefined && (value.killedByPlayerOrPets !== true || context !== "entity"))
    throw Error("Player or pet kill condition requires entity loot: " + label);
  if (value.killedByEntity !== undefined && (context !== "entity" || !validItem.test(value.killedByEntity)))
    throw Error("Entity kill condition requires entity loot and a namespaced entity ID: " + label);
  if (value.onFire !== undefined && (context !== "entity" || typeof value.onFire !== "boolean"))
    throw Error("On-fire condition requires entity loot and a boolean value: " + label);
  if (value.lootingChance !== undefined) {
    validateProbability(value.lootingChance.chance, label + ".lootingChance.chance");
    if (!Number.isFinite(value.lootingChance.multiplier) || value.lootingChance.multiplier < 0)
      throw Error("Invalid loot looting multiplier: " + label);
  }
  if (value.difficultyChance !== undefined) {
    const { default: defaultChance, peaceful, easy, normal, hard } = value.difficultyChance;
    const chances = [defaultChance, peaceful ?? defaultChance, easy ?? defaultChance, normal ?? defaultChance, hard ?? defaultChance];
    if (chances.some(chance => !Number.isFinite(chance) || chance < 0))
      throw Error("Invalid loot difficulty chance: " + label);
  }
  if (value.regionalDifficultyChance !== undefined)
    validateProbability(value.regionalDifficultyChance, label + ".regionalDifficultyChance");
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
      if (pool.bedrockConditions) validateConditions(pool.bedrockConditions, context, table.id);
      if (pool.tiers) {
        const { initialRange, bonusRolls, bonusChance } = pool.tiers;
        validateRange(initialRange, table.id + ".tiers.initialRange");
        validateRange(bonusRolls, table.id + ".tiers.bonusRolls");
        validateProbability(bonusChance, table.id + ".tiers.bonusChance");
        if (initialRange < 1) throw Error("Invalid loot initial tier range: " + table.id);
      }
      if (!Array.isArray(pool.entries) || !pool.entries.length)
        throw Error("Empty loot pool: " + table.id);
      for (const entry of pool.entries) {
        validateConditions(entry, context, table.id);
        const weight = entry.weight ?? 1;
        if (!Number.isInteger(weight) || weight < 1 || weight > 32767)
          throw Error("Invalid loot weight: " + table.id);
        const quality = entry.quality ?? 0;
        if (!Number.isInteger(quality) || quality < -2147483648 || quality > 2147483647)
          throw Error("Invalid loot quality: " + table.id);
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
          for (const effect of entry.functions ?? []) {
            switch (effect.kind) {
              case "setCount":
              case "looting":
                validateRange(effect.count, table.id + "." + effect.kind);
                break;
              case "setData":
                validateRange(effect.data, table.id + "." + effect.kind);
                break;
              case "enchantRandomly":
                break;
              case "furnaceSmelt":
                if (effect.conditions) validateConditions(effect.conditions, context, table.id + ".furnaceSmelt");
                break;
              case "setLore":
                if (!Array.isArray(effect.lore) || effect.lore.some((line: unknown) => typeof line !== "string"))
                  throw Error("Invalid loot lore: " + table.id);
                break;
              case "randomAuxValue":
                if (!Array.isArray(effect.values)) throw Error("Invalid loot aux range: " + table.id);
                validateRange(effect.values, table.id + ".randomAuxValue");
                break;
              case "explorationMap":
                if (!/^[a-z0-9_]+$/.test(effect.bedrockDestination) || !validItem.test(effect.javaDestination) ||
                    (effect.javaDecoration !== undefined && !validItem.test(effect.javaDecoration)))
                  throw Error("Invalid loot exploration map destination or decoration: " + table.id);
                break;
              case "enchantRandomGear":
                validateProbability(effect.chance, table.id + "." + effect.kind);
                break;
              case "specificEnchantments": {
                const ids = new Set<string>();
                if (!effect.enchantments.length) throw Error("Empty loot enchantments: " + table.id);
                for (const { id, level } of effect.enchantments) {
                  if (!validItem.test(id) || ids.has(id)) throw Error("Invalid or duplicate loot enchantment: " + id);
                  ids.add(id);
                  validateRange(level, table.id + "." + id);
                  if ((typeof level === "number" ? level : level[0]) < 1)
                    throw Error("Invalid loot enchantment level: " + id);
                }
                break;
              }
              default:
                throw Error("Unknown loot item function: " + table.id);
            }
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
