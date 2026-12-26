import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../content.mts";
import type { RecipeDefinition, RecipeIngredient, RecipeResult } from "../../../sdk/recipe.mts";
import { maxDurability } from "../tools/tool-profile.mts";

export const qualifyItem = (namespace: string, id: string) =>
  id.includes(":") ? id : namespace + ":" + id;
export function normalizeIngredient(namespace: string, ingredient: RecipeIngredient) {
  return typeof ingredient === "string"
    ? { item: qualifyItem(namespace, ingredient) }
    : { tag: ingredient.tag };
}
export function stationTag(namespace: string, id: string) {
  return namespace + "_" + id;
}
export const defaultCookingTicks = (kind: string) =>
  kind === "campfire" ? 600 : kind === "smelting" ? 200 : 100;

export function validateRecipes(c: Config, content: ContentDefinitions) {
  const seen = new Set<string>(),
    items = new Map(content.items.map((i) => [i.id, i])),
    blocks = new Map(content.blocks.map((b) => [b.id, b]));
  const bedrock = c.targets.some((t) => t === "bedrock" || t === "netease");
  const idPattern = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
  function item(id: string) {
    if (typeof id !== "string" || !idPattern.test(qualifyItem(c.id, id)))
      throw Error("Invalid recipe item: " + id);
    const [namespace, local] = qualifyItem(c.id, id).split(":");
    if (namespace === c.id && !items.has(local) && !blocks.has(local))
      throw Error("Unknown local recipe item: " + id);
    return namespace === c.id ? items.get(local) : undefined;
  }
  function ingredient(value: RecipeIngredient) {
    if (typeof value === "string") item(value);
    else if (!value || typeof value.tag !== "string" || !idPattern.test(value.tag))
      throw Error("Invalid recipe ingredient");
  }
  function resultCount(result: RecipeResult, label: string, id: string) {
    if (!result) throw Error(`Recipe needs ${label}: ${id}`);
    const output = item(result.item),
      count = result.count ?? 1;
    if (
      !Number.isInteger(count) ||
      count < 1 ||
      count >
        (output
          ? (output.maxStackSize ?? (maxDurability(output) || output.equipment ? 1 : 64))
          : 64)
    )
      throw Error(`Invalid recipe ${label} count: ${id}`);
    return count;
  }
  for (const r of content.recipes ?? []) {
    if (!r || typeof r.id !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(r.id) || seen.has(r.id))
      throw Error("Invalid or duplicate recipe id: " + r?.id);
    seen.add(r.id);
    const count = resultCount(r.result, "result", r.id);
    if (r.kind === "shaped" || r.kind === "shapeless") {
      if (r.byproducts !== undefined && !Array.isArray(r.byproducts))
        throw Error("Invalid recipe byproducts: " + r.id);
      for (const byproduct of r.byproducts ?? []) resultCount(byproduct, "byproduct", r.id);
      if (r.station !== undefined && !blocks.get(r.station)?.craftingTable)
        throw Error("Recipe requires a registered crafting table: " + r.id);
      if (r.kind === "shaped") {
        if (
          !Array.isArray(r.pattern) ||
          r.pattern.length < 1 ||
          r.pattern.length > 3 ||
          r.pattern.some(
            (row) =>
              typeof row !== "string" ||
              row.length < 1 ||
              row.length > 3 ||
              row.length !== r.pattern[0].length,
          ) ||
          !r.key
        )
          throw Error("Invalid shaped recipe pattern: " + r.id);
        const used = new Set(r.pattern.join("").replaceAll(" ", ""));
        if (
          !used.size ||
          Object.keys(r.key).length !== used.size ||
          [...used].some((key) => !Object.hasOwn(r.key, key))
        )
          throw Error("Recipe pattern/key mismatch: " + r.id);
        for (const value of Object.values(r.key)) ingredient(value);
      } else {
        if (!Array.isArray(r.ingredients) || r.ingredients.length < 1 || r.ingredients.length > 9)
          throw Error("Shapeless recipe needs 1–9 ingredients: " + r.id);
        r.ingredients.forEach(ingredient);
      }
    } else if (r.kind === "smithing") {
      item(r.template);
      item(r.base);
      item(r.addition);
      if (count !== 1) throw Error("Smithing produces one item: " + r.id);
      if (c.targets.includes("netease") && r.addition !== "minecraft:netherite_ingot")
        throw Error("NetEase smithing transform requires netherite ingot: " + r.id);
    } else if (r.kind === "brewing") {
      item(r.input);
      item(r.reagent);
      if (count !== 1) throw Error("Brewing produces one item: " + r.id);
    } else if (r.kind === "stonecutting") ingredient(r.ingredient);
    else if (["smelting", "blasting", "smoking", "campfire"].includes(r.kind)) {
      ingredient(r.ingredient);
      if (
        r.cookingTicks !== undefined &&
        (!Number.isInteger(r.cookingTicks) || r.cookingTicks < 1 || r.cookingTicks > 72000)
      )
        throw Error("Invalid cooking time: " + r.id);
      if (r.experience !== undefined && (!Number.isFinite(r.experience) || r.experience < 0))
        throw Error("Invalid cooking experience: " + r.id);
      if (bedrock && (count !== 1 || r.cookingTicks !== undefined || r.experience !== undefined))
        throw Error("Bedrock cooking uses native time, experience and single output: " + r.id);
    } else throw Error("Unknown recipe kind: " + (r as RecipeDefinition).kind);
  }
  for (const b of content.blocks) {
    if (
      b.craftingTable &&
      (b.container ||
        typeof b.craftingTable.title !== "string" ||
        !b.craftingTable.title.trim() ||
        stationTag(c.id, b.id).length > 64)
    )
      throw Error("Invalid crafting table: " + b.id);
  }
}

export function smithingTags(c: Config, content: ContentDefinitions, id: string) {
  const tags = new Set<string>(),
    full = qualifyItem(c.id, id);
  for (const r of content.recipes ?? [])
    if (r.kind === "smithing") {
      if (qualifyItem(c.id, r.template) === full) tags.add("minecraft:transform_templates");
      if (qualifyItem(c.id, r.base) === full) tags.add("minecraft:transformable_items");
      if (qualifyItem(c.id, r.addition) === full) tags.add("minecraft:transform_materials");
    }
  return [...tags];
}
