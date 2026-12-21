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
    | { readonly item: `${string}:${string}`; readonly count?: LootRange }
    | { readonly table: string }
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

export function defineLootTable<const Id extends string>(
  definition: LootTableDefinition & { readonly id: Id },
) {
  return definition;
}
