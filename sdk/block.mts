import type {
  BlockBreakEvent,
  BlockSnapshot,
  CancelableEvent,
  PlayerSnapshot,
  EventListener,
} from "./events.mts";
import type { ContainerScreen } from "./ui/container.mts";
import type {
  ActionHost,
  TickScope,
  ScriptData,
  ScriptFields,
  ScriptLocation,
  ScriptPlayer,
  ScriptResult,
} from "./script.mts";
import type { InventoryStack, Inventory } from "./game.mts";

export interface BlockInteractedEvent {
  readonly block: BlockSnapshot;
  readonly player: PlayerSnapshot;
}
export type BlockStateValue = string | number | boolean;
export type BlockStates = Readonly<Record<string, readonly BlockStateValue[]>>;
export interface BlockBox {
  readonly from: readonly [number, number, number];
  readonly to: readonly [number, number, number];
}
export interface BlockModel {
  /** Shared Blockbench Bedrock geometry, with the base at y = 0. */
  readonly geometry: `models/${string}.geo.json`;
}
export type BedrockBlockMaterials = Readonly<Record<string, string | {
  readonly texture?: `textures/${string}`;
  /** Texture key supplied by the base game rather than this project. */
  readonly textureKey?: string;
  readonly renderMethod?: "opaque" | "alpha_test" | "blend";
}>>;
export type BedrockPlacement = readonly { readonly faces: readonly string[]; readonly blocks?: readonly string[] }[];
export interface BlockVariant<S extends BlockStates = BlockStates> {
  readonly when: { readonly [K in keyof S]?: S[K][number] };
  readonly texture?: `textures/${string}`;
  /** False restores the normal full-block model. */
  readonly model?: BlockModel | false;
  readonly light?: number;
  readonly collision?: BlockBox | false;
  readonly selection?: BlockBox;
  readonly redstone?: { readonly output: number };
  /** Bedrock state-specific drops: suppress all drops or use the block's own table. */
  readonly bedrockDrop?: "none" | "block";
  /** Bedrock state-specific registered loot table. */
  readonly bedrockLoot?: import("./loot.mts").LootTableDefinition;
  /** Bedrock permutation rotation in degrees. */
  readonly bedrockRotation?: readonly [number, number, number];
  /** Bedrock geometry identifier for a state-specific native model. */
  readonly bedrockGeometry?: `geometry.${string}`;
  readonly mapColor?: string;
  readonly lightDampening?: number;
  readonly destroyTime?: number;
  readonly explosionResistance?: number;
  readonly bedrockMaterials?: BedrockBlockMaterials;
  readonly bedrockPlacement?: BedrockPlacement;
}
export interface ContainerSlotChangeEvent {
  readonly block: BlockSnapshot;
  readonly slot: number;
  readonly previous?: InventoryStack;
  readonly current?: InventoryStack;
  readonly player?: PlayerSnapshot;
}
/** A registered block and its matching inventory item. */
export interface BlockProperties {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  /** Bedrock map tint and light blocked by this block. */
  readonly mapColor?: string;
  readonly lightDampening?: number;
  /** Bedrock material render mode for a uniform block texture. */
  readonly renderMethod?: "opaque" | "alpha_test" | "blend";
  readonly tags?: readonly string[];
  /** Bedrock face materials. A string refers to another named material in the same map. */
  readonly bedrockMaterials?: BedrockBlockMaterials;
  /** Materials are supplied by all state variants instead of the base block. */
  readonly bedrockVariantMaterialsOnly?: boolean;
  /** Declare geometry only in permutations when the base has none. */
  readonly bedrockVariantGeometryOnly?: boolean;
  /** Explicitly emit the native full collision box instead of omitting it. */
  readonly bedrockFullCollision?: boolean;
  /** Existing Bedrock geometry identifier and native placement constraints. */
  readonly bedrockGeometry?: `geometry.${string}`;
  readonly bedrockPlacement?: BedrockPlacement;
  /** Leave these components unspecified so Bedrock applies its native defaults. */
  readonly bedrockDefaultExplosion?: boolean;
  readonly bedrockDefaultLight?: boolean;
  /** Placed features associated with this block, keyed by Java biome tag. */
  readonly javaFeatures?: readonly { id: string; tag: string; step: "underground_ores" | "vegetal_decoration" }[];
  /** Fraction of horizontal velocity retained by the Java engine. */
  readonly friction?: number;
  readonly support?: {face:"up"|"side"; blocks?: readonly string[]; upper?: {when:Readonly<Record<string,string|boolean|number>>; block:string}};
  readonly flammability?: {spread:number; burn:number};
  /** Use legacy Bedrock flammability field names when the content requires them. */
  readonly bedrockFlammabilityStyle?: "legacy";
  readonly pistonReaction?: "block" | "destroy";
  readonly redstoneConductor?: boolean;
  readonly id: string;
  /** Applies to the inventory item of this block. */
  readonly creative?: import("./creative.mts").CreativePlacement;
  readonly displayName?: string;
  readonly texture: `textures/${string}`;
  /** Flat sprite for inventory UIs that cannot draw the block model. */
  readonly inventoryIcon?: `textures/${string}`;
  readonly model?: BlockModel;
  readonly destroyTime?: number;
  readonly explosionResistance?: number;
  readonly light?: number;
  readonly dropsSelf?: boolean;
  readonly loot?: import("./loot.mts").LootTableDefinition;
  /** The first value in each state declaration is the default. */
  readonly states?: BlockStates;
  readonly variants?: readonly BlockVariant[];
  /** Block-local collision and selection extents in pixels within a 16³ block. */
  readonly collision?: BlockBox | false;
  readonly selection?: BlockBox;
  readonly redstone?: { readonly output: number };
  /** Native scheduled tick interval for onTick, in game ticks. */
  readonly tickInterval?: number;
  /** Inclusive random delay, optionally selected by the current state after each tick. */
  readonly tickRanges?: readonly {when:Readonly<Record<string,string|boolean|number>>; range: readonly [number,number]}[];
  readonly craftingTable?: { readonly title: string };
  readonly container?: {
    readonly rows: 1 | 2 | 3 | 4 | 5 | 6;
    readonly title?: string;
    readonly screen?: ContainerScreen;
    readonly loot?: import("./loot.mts").LootTableDefinition;
  };
}

export interface ScriptBlock<D extends ScriptData = {}>
  extends BlockSnapshot, ScriptLocation, ActionHost, TickScope {
  readonly redstonePower: number;
  readonly inventory: Inventory | undefined;
  readonly data: ScriptFields<D>;
}
export type BlockView = Omit<BlockVariant, "when">;
export interface BlockScript<D extends ScriptData> {
  data?: D;
  render?(self: { readonly data: Readonly<ScriptFields<D>> }): BlockView;
  onPlace?(self: ScriptBlock<D>, previousTypeId: string): ScriptResult;
  onInteract?(self: ScriptBlock<D>, player: ScriptPlayer): ScriptResult;
  onTick?(self: ScriptBlock<D>): ScriptResult;
  onRandomTick?(self: ScriptBlock<D>): ScriptResult;
  onContainerChange?(self: ScriptBlock<D>, event: ContainerSlotChangeEvent): ScriptResult;
  beforeInteract?: EventListener<BlockInteractedEvent & CancelableEvent>;
  beforeBreak?: EventListener<BlockBreakEvent & CancelableEvent>;
  afterBreak?: EventListener<BlockBreakEvent>;
}
export type BlockDefinition<D extends ScriptData = {}> = BlockProperties & BlockScript<D>;
export function defineBlock<
  const Id extends string,
  const S extends BlockStates = BlockStates,
  D extends ScriptData = {},
>(
  definition: Omit<BlockProperties, "states" | "variants"> & {
    readonly id: Id;
    readonly states?: S;
    readonly variants?: readonly BlockVariant<NoInfer<S>>[];
  } & BlockScript<D>,
) {
  return definition;
}
