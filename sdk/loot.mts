import type { ItemRef } from "./resource.mts";
export const lootTableId = /^[a-z][a-z0-9_]{0,63}$/;

export type LootRange = number | readonly [min: number, max: number];
export type LootContext = "generic" | "block" | "entity" | "chest";

export interface LootConditions {
  /** Probability from zero to one, evaluated by the native loot engine. */
  readonly chance?: number;
  readonly killedByPlayer?: true;
  readonly killedByEntity?: `${string}:${string}`;
  /** Bedrock family only. */
  readonly killedByPlayerOrPets?: true;
  readonly onFire?: boolean;
  readonly lootingChance?: { readonly chance: number; readonly multiplier: number };
  /** Bedrock family only. Values at or above one always pass. */
  readonly difficultyChance?: {
    readonly default: number;
    readonly peaceful?: number;
    readonly easy?: number;
    readonly normal?: number;
    readonly hard?: number;
  };
  /** Bedrock family only. Maximum probability scaled by regional difficulty. */
  readonly regionalDifficultyChance?: number;
}

export type LootItemFunction =
  | { readonly kind: "setCount"; readonly count: LootRange }
  | { readonly kind: "looting"; readonly count: LootRange }
  /** Bedrock family only. Native item data value. */
  | { readonly kind: "setData"; readonly data: number }
  | { readonly kind: "enchantRandomly" }
  | { readonly kind: "furnaceSmelt"; readonly conditions?: LootConditions }
  | { readonly kind: "setLore"; readonly lore: readonly string[] }
  /** Bedrock family only. Java keeps the item's default variant. */
  | { readonly kind: "randomAuxValue"; readonly values: readonly [min: number, max: number] }
  | {
      readonly kind: "explorationMap";
      readonly bedrockDestination: string;
      /** Java structure tag ID. */
      readonly javaDestination: `${string}:${string}`;
      readonly javaDecoration?: `${string}:${string}`;
    }
  /** Bedrock family only. */
  | { readonly kind: "enchantRandomGear"; readonly chance: number }
  | {
      readonly kind: "specificEnchantments";
      readonly enchantments: readonly {
        readonly id: `${string}:${string}`;
        readonly level: LootRange;
      }[];
    };

interface WeightedLoot extends LootConditions {
  readonly weight?: number;
  /** Signed modifier applied to the entry weight according to loot context luck. */
  readonly quality?: number;
}

export type LootEntry = WeightedLoot &
  (
    | { readonly item: ItemRef | `${string}:${string}`; readonly count?: LootRange;
        /** Bedrock durability fraction assigned to the generated item. */
        readonly damageFraction?: LootRange;
        /** Enchantment level and whether treasure enchantments are allowed. */
        readonly enchantLevels?: { readonly levels: LootRange; readonly treasure: boolean };
        /** Functions run in declaration order after count, damageFraction and enchantLevels. */
        readonly functions?: readonly LootItemFunction[];
      }
    | { readonly table: LootTableDefinition }
    | { readonly empty: true }
  );

export interface LootPool extends LootConditions {
  /** For tiered pools, these rolls are the Java weighted fallback. */
  readonly rolls?: LootRange;
  /** Bedrock selects one entry by tier order. Java uses a weighted pool. */
  readonly tiers?: {
    readonly initialRange: number;
    readonly bonusRolls: number;
    readonly bonusChance: number;
  };
  /** Difficulty gates applied only on Bedrock-family targets. */
  readonly bedrockConditions?: Pick<LootConditions, "difficultyChance" | "regionalDifficultyChance">;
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
