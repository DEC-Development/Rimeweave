import type { ItemRef } from "./resource.mts";
export const lootTableId = /^[a-z][a-z0-9_]{0,63}$/;

export type LootRange = number | readonly [min: number, max: number];
export type LootContext = "generic" | "block" | "entity" | "chest";

export interface LootConditions {
  /** Probability from zero to one, evaluated by the native loot engine. */
  readonly chance?: number;
  readonly killedByPlayer?: true;
}

interface WeightedLoot extends LootConditions {
  readonly weight?: number;
}

export type LootEntry = WeightedLoot &
  (
    | { readonly item: ItemRef | `${string}:${string}`; readonly count?: LootRange;
        /** Bedrock durability fraction assigned to the generated item. */
        readonly damageFraction?: number | readonly [number, number];
        /** Bedrock enchantment level and whether treasure enchantments are allowed. */
        readonly enchantLevels?: { readonly levels: LootRange; readonly treasure: boolean } }
    | { readonly table: LootTableDefinition }
    | { readonly empty: true }
  );

export interface LootPool extends LootConditions {
  readonly rolls?: LootRange;
  readonly entries: readonly LootEntry[];
}

/** Each pool rolls independently. Eligible entries are selected by relative weight. */
export interface LootTableDefinition {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  readonly id: string;
  readonly context?: LootContext;
  readonly pools: readonly LootPool[];
}

/** Each drop rolls independently. Use pools for weighted alternatives. */
type Drops = readonly (LootEntry | ItemRef | `${string}:${string}`)[];
/** Defer the list when an item or block also refers to its own loot table. */
export type LootTableInput = Omit<LootTableDefinition, "pools"> & (
  | { readonly drops: Drops | (() => Drops) }
  | { readonly pools: readonly LootPool[] | (() => readonly LootPool[]) }
);

export function defineLootTable<const Id extends string>(
  definition: LootTableInput & { readonly id: Id },
): LootTableDefinition & { readonly id: Id } {
  function resolve(): readonly LootPool[] {
    if ("pools" in definition) return typeof definition.pools === "function" ? definition.pools() : definition.pools;
    const drops = typeof definition.drops === "function" ? definition.drops() : definition.drops;
    return drops.map(drop => ({ entries: [typeof drop === "string" || "id" in drop ? { item: drop } : drop] }));
  }
  const { id, context, wiki } = definition;
  let pools: readonly LootPool[] | undefined;
  return { id, context, wiki, get pools() { return pools ??= resolve(); } };
}
