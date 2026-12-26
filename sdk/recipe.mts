import type { ItemRef, BlockRef } from "./resource.mts";
import type { ItemId } from "./item.mts";

/** A namespaced or locally registered item, or a native item tag. */
export type RecipeIngredient = string | { readonly tag: ItemId };
export interface RecipeResult {
  readonly item: string;
  readonly count?: number;
}
interface RecipeBase {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  readonly id: string;
  readonly result: RecipeResult;
}
interface CraftingRecipeBase extends RecipeBase {
  /** Local block ID of a registered crafting table. Defaults to the vanilla workbench. */
  readonly station?: string;
  /** Extra Bedrock and NetEase outputs. Java uses native ingredient remainders. */
  readonly byproducts?: readonly RecipeResult[];
}
export interface ShapedRecipe extends CraftingRecipeBase {
  readonly kind: "shaped";
  readonly pattern: readonly string[];
  readonly key: Readonly<Record<string, RecipeIngredient>>;
}
export interface ShapelessRecipe extends CraftingRecipeBase {
  readonly kind: "shapeless";
  readonly ingredients: readonly RecipeIngredient[];
}
export interface CookingRecipe extends RecipeBase {
  readonly kind: "smelting" | "blasting" | "smoking" | "campfire";
  readonly ingredient: RecipeIngredient;
  readonly cookingTicks?: number;
  readonly experience?: number;
}
export interface StonecuttingRecipe extends RecipeBase {
  readonly kind: "stonecutting";
  readonly ingredient: RecipeIngredient;
}
export interface SmithingRecipe extends RecipeBase {
  readonly kind: "smithing";
  readonly template: string;
  readonly base: string;
  readonly addition: string;
}
export interface BrewingRecipe extends RecipeBase {
  readonly kind: "brewing";
  readonly input: string;
  readonly reagent: string;
}
export type RecipeDefinition =
  ShapedRecipe | ShapelessRecipe | CookingRecipe | StonecuttingRecipe | SmithingRecipe | BrewingRecipe;
type IngredientInput = RecipeIngredient | ItemRef;
type ResultInput = { readonly item: string | ItemRef; readonly count?: number };
type RecipeInput<T = RecipeDefinition> = T extends RecipeDefinition ? {
  [K in keyof T]: K extends "result" ? string | ItemRef | ResultInput
    : K extends "byproducts" ? readonly ResultInput[]
    : K extends "ingredient" ? IngredientInput
    : K extends "ingredients" ? readonly IngredientInput[]
    : K extends "key" ? Readonly<Record<string, IngredientInput>>
    : K extends "template" | "base" | "addition" | "input" | "reagent" ? string | ItemRef
    : K extends "station" ? BlockRef | string : T[K]
} : never;

function local(value: string | ItemRef) {
  return typeof value === "string" ? value : value.id;
}
function recipeResult(output: ResultInput): RecipeResult {
  return { ...output, item: local(output.item) };
}
function ingredient(value: IngredientInput) {
  return typeof value === "object" && "tag" in value ? value : local(value);
}
export function defineRecipe<const Id extends string>(definition: RecipeInput & { readonly id: Id }): RecipeDefinition & { readonly id: Id } {
  const output = definition.result;
  const result = typeof output === "object" && "item" in output
    ? recipeResult(output) : { item: local(output) };
  switch (definition.kind) {
    case "shaped": return { ...definition, result, station: definition.station && local(definition.station),
      byproducts: definition.byproducts?.map(recipeResult),
      key: Object.fromEntries(Object.entries(definition.key).map(([key, value]) => [key, ingredient(value)])) };
    case "shapeless": return { ...definition, result, station: definition.station && local(definition.station),
      byproducts: definition.byproducts?.map(recipeResult),
      ingredients: definition.ingredients.map(ingredient) };
    case "smithing": return { ...definition, result, template: local(definition.template), base: local(definition.base), addition: local(definition.addition) };
    case "brewing": return { ...definition, result, input: local(definition.input), reagent: local(definition.reagent) };
    default: return { ...definition, result, ingredient: ingredient(definition.ingredient) };
  }
}
