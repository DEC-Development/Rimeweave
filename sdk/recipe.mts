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
export type RecipeDefinition =
  ShapedRecipe | ShapelessRecipe | CookingRecipe | StonecuttingRecipe | SmithingRecipe;
export function defineRecipe<const Id extends string>(
  definition: RecipeDefinition & { readonly id: Id },
) {
  return definition;
}
