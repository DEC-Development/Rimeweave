import type { Config } from "../project/types.mts";
import type { ContentDefinitions } from "../compiler/content.mts";
import {
  defaultCookingTicks,
  normalizeIngredient,
  qualifyItem,
  stationTag,
} from "../compiler/recipes/validate.mts";
import type { Files } from "../build/artifacts.mts";
import { vanillaItems, vanillaPotions } from "../../sdk/vanilla.mts";
import { bedrockItemId } from "./bedrock/content/vanilla-ids.mts";
import { fabric1211ItemFallbacks, java1211 } from "./java/versions/1.21.1.mts";

const vanillaPotionIds = new Set<string>(Object.values(vanillaPotions));

export function recipeResources(
  c: Config,
  content: ContentDefinitions,
  target: Config["targets"][number],
  files: Files,
) {
  const java = target === "fabric" || target === "neoforge" || target==="forge",
    prefix = java
      ? `data/${c.id}/recipe/`
      : target === "bedrock"
        ? `${c.id}_BP/recipes/`
        : "behavior_pack/recipes/";
  const useFabric1211Items = target === "fabric" && (c.resolvedMinecraft ?? java1211.minecraft) === java1211.minecraft;
  const fallback = (id: string) => target === "bedrock" ? bedrockItemId(id)
    : useFabric1211Items ? fabric1211ItemFallbacks[id] ?? id : id;
  const item = (id: string) => qualifyItem(c.id, fallback(id)),
    ingredient = (value: import("../../sdk/recipe.mts").RecipeIngredient) =>
      normalizeIngredient(c.id, typeof value === "string" ? fallback(value) : value);
  for (const r of content.recipes ?? []) {
    if (java && r.kind === "brewing") continue;
    // Stone swords stand in for loot only. Recycling them would convert cobblestone into copper.
    if (useFabric1211Items && (r.kind === "smelting" || r.kind === "blasting") &&
      r.ingredient === vanillaItems.copper_sword) continue;
    const result = { item: item(r.result.item), count: r.result.count ?? 1 },
      javaResult = { id: result.item, count: result.count };
    let name: string, data: Record<string, unknown>;
    if (r.kind === "shaped" || r.kind === "shapeless") {
      if (java && r.station) continue;
      const payload =
        r.kind === "shaped"
          ? {
              pattern: r.pattern,
              key: Object.fromEntries(Object.entries(r.key).map(([k, v]) => [k, ingredient(v)])),
            }
          : { ingredients: r.ingredients.map(ingredient) };
      name = java ? `crafting_${r.kind}` : `recipe_${r.kind}`;
      data = {
        ...payload,
        ...(java
          ? { category: "misc", result: javaResult }
          : {
              tags: [r.station ? stationTag(c.id, r.station) : "crafting_table"],
              ...(r.kind === "shaped" && target === "bedrock" ? { assume_symmetry: true } : {}),
              result: r.byproducts?.length
                ? [
                    result,
                    ...r.byproducts.map((output) => ({
                      item: item(output.item),
                      count: output.count ?? 1,
                    })),
                  ]
                : result,
              unlock: { context: "AlwaysUnlocked" },
            }),
      };
    } else if (r.kind === "smithing") {
      name = java ? "smithing_transform" : "recipe_smithing_transform";
      data = java
        ? {
            template: { item: item(r.template) },
            base: { item: item(r.base) },
            addition: { item: item(r.addition) },
            result: javaResult,
          }
        : {
            tags: ["smithing_table"],
            template: item(r.template),
            base: item(r.base),
            addition: item(r.addition),
            result: result.item,
          };
    } else if (r.kind === "brewing") {
      name = "recipe_brewing_container";
      const input = item(r.input);
      data = {
        tags: ["brewing_stand"],
        input: input === vanillaPotions.awkward ? "minecraft:potion:4" : input,
        reagent: item(r.reagent),
        output: vanillaPotionIds.has(result.item)
          ? result.item.replace("minecraft:", "minecraft:potion_type:")
          : result.item,
      };
    } else if (r.kind === "stonecutting") {
      name = java ? "stonecutting" : "recipe_shapeless";
      data = java
        ? { ingredient: ingredient(r.ingredient), result: javaResult }
        : { tags: ["stonecutter"], ingredients: [ingredient(r.ingredient)], result, priority: 0,
            ...(target === "bedrock" ? { unlock: { context: "AlwaysUnlocked" } } : {}) };
    } else {
      name = java ? (r.kind === "campfire" ? "campfire_cooking" : r.kind) : "recipe_furnace";
      const station = {
        smelting: "furnace",
        blasting: "blast_furnace",
        smoking: "smoker",
        campfire: "campfire",
      }[r.kind];
      data = java
        ? {
            ingredient: ingredient(r.ingredient),
            result: javaResult,
            experience: r.experience ?? 0,
            cookingtime: r.cookingTicks ?? defaultCookingTicks(r.kind),
          }
        : {
            tags: [station],
            input: typeof r.ingredient === "string" ? item(r.ingredient) : ingredient(r.ingredient),
            output: result.item,
            unlock: { context: "AlwaysUnlocked" },
          };
    }
    if (java)
      files[`data/${c.id}/advancement/recipes/${r.id}.json`] = JSON.stringify(
        {
          criteria: { unlock: { trigger: "minecraft:tick" } },
          rewards: { recipes: [c.id + ":" + r.id] },
        },
        null,
        2,
      );
    files[prefix + r.id + ".json"] = JSON.stringify(
      java
        ? { type: "minecraft:" + name, ...data }
        : {
            format_version: r.kind === "brewing" ? "1.12" : target === "netease" ? "1.20.10" : "1.21.50",
            ["minecraft:" + name]: { description: { identifier: c.id + ":" + r.id }, ...data },
          },
      null,
      2,
    );
  }
}
