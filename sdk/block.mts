import type { ComputedValues, InstanceFields, StateValues } from "./object.mts";
import type { BlockInteraction } from "./interaction.mts";
export type { BlockInteraction } from "./interaction.mts";
import { objectDefinition, type GameObject, type ObjectId, type ObjectOptions } from "./object.mts";
import type { Resource, BlockRef } from "./resource.mts";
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
export type BlockMaterials = Readonly<Record<string, string | {
  readonly texture?: `textures/${string}`;
  /** Texture key supplied by the base game rather than this project. */
  readonly textureKey?: string;
  readonly opacity?: "opaque" | "cutout" | "translucent";
}>>;
export interface BlockVariant<S extends BlockStates = BlockStates> {
  readonly when: { readonly [K in keyof S]?: S[K][number] };
  readonly texture?: `textures/${string}`;
  /** False restores the normal full-block model. */
  readonly model?: BlockModel | false;
  readonly light?: number;
  readonly collision?: BlockBox | false;
  readonly selection?: BlockBox;
  readonly redstone?: { readonly output: number };
  /** state-specific drops: suppress all drops or use the block's own table. */
  readonly drop?: "none" | "block";
  /** state-specific registered loot table. */
  readonly loot?: import("./loot.mts").LootTableDefinition;
  /** permutation rotation in degrees. */
  readonly rotation?: readonly [number, number, number];
  /** Named model for this state. */
  readonly mesh?: string;
  readonly mapColor?: string;
  readonly lightDampening?: number;
  readonly destroyTime?: number;
  readonly explosionResistance?: number;
  readonly materials?: BlockMaterials;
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
  /** Tool category that mines this block at its effective speed. */
  readonly preferredTool?: Exclude<import("./item.mts").ToolKind, "sword">;
  readonly wiki?: import("./wiki.mts").WikiNotes;
  /** map tint and light blocked by this block. */
  readonly mapColor?: string;
  readonly lightDampening?: number;
  /** material render mode for a uniform block texture. */
  readonly opacity?: "opaque" | "cutout" | "translucent";
  readonly tags?: readonly string[];
  /** face materials. A string refers to another named material in the same map. */
  readonly materials?: BlockMaterials | "variants";
  /** Named model in the resource pack. Use "variants" when states supply every model. */
  readonly mesh?: string;
  /** Crossed planes for flowers or rows for field crops. */
  readonly plant?: "cross" | "crop";
  /** Fraction of horizontal velocity retained by the Java engine. */
  readonly friction?: number;
  readonly support?: {face:"up"|"side"; blocks?: readonly string[]; upper?: {when:Readonly<Record<string,string|boolean|number>>; block:string}};
  readonly flammability?: {spread:number; burn:number};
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
export interface BlockScript<D extends ScriptData, Self = ScriptBlock<D>> {
  data?: D;
  render?(self: { readonly data: Readonly<ScriptFields<D>> }): BlockView;
  onPlace?(self: Self, previousTypeId: string): ScriptResult;
  onInteract?(self: Self, player: ScriptPlayer, event: BlockInteraction): ScriptResult;
  onTick?(self: Self): ScriptResult;
  onRandomTick?(self: Self): ScriptResult;
  onContainerChange?(self: Self, event: ContainerSlotChangeEvent): ScriptResult;
  beforeInteract?: EventListener<BlockInteractedEvent & CancelableEvent>;
  beforeBreak?: EventListener<BlockBreakEvent & CancelableEvent>;
  afterBreak?: EventListener<BlockBreakEvent>;
}
export type BlockDefinition<D extends ScriptData = {}> = BlockProperties & BlockScript<D>;
type Support<S extends BlockStates = BlockStates, C = {}> = {
  /** The special value "self" allows this block to support another of its own kind. */
  readonly support?: Omit<NonNullable<BlockProperties["support"]>, "blocks" | "upper"> & {
    blocks?: readonly (string | BlockRef)[];
    upper?: Omit<
      NonNullable<NonNullable<BlockProperties["support"]>["upper"]>,
      "block" | "when"
    > & {
      readonly when: Variant<S, C>["when"];
      block: string | BlockRef;
    };
  };
};

type BlockInstance<S extends BlockStates, D extends ScriptData, C> = ScriptBlock<D> &
  InstanceFields<S, C>;
type BlockHooks<S extends BlockStates, D extends ScriptData, C> = Omit<
  BlockScript<D, BlockInstance<S, D, C>>,
  "render" | "data"
>;
type BlockDerivations<S extends BlockStates, D extends ScriptData> = Record<
  string,
  (self: ViewContext<S> & { readonly data: Readonly<ScriptFields<D>> }) => unknown
>;
type ViewContext<S extends BlockStates> = { readonly state: Readonly<StateValues<S>> };
type Variant<S extends BlockStates, C = {}> = BlockView & {
  readonly when:
    | BlockVariant<S>["when"]
    | ((self: ViewContext<S> & { readonly computed: ComputedValues<C> }) => boolean);
};
type BlockOptions<S extends BlockStates, D extends ScriptData, C> = Omit<
  BlockProperties,
  "states" | "variants" | "support" | "texture" | "tickRanges"
> &
  Support<NoInfer<S>, NoInfer<C>> & {
    readonly tickRanges?: readonly {
      when?: Variant<NoInfer<S>, NoInfer<C>>["when"];
      range: readonly [number, number];
    }[];
    readonly texture?: BlockProperties["texture"];
    readonly state?: S;
    readonly data?: D;
    readonly computed?: C & BlockDerivations<NoInfer<S>, NoInfer<D>>;
    readonly traits?: readonly BlockHooks<NoInfer<S>, D, NoInfer<C>>[];
    readonly variants?: readonly Variant<NoInfer<S>, NoInfer<C>>[];
    render?(
      self: ViewContext<NoInfer<S>> & {
        readonly computed: ComputedValues<NoInfer<C>>;
        readonly data: Readonly<ScriptFields<D>>;
      },
    ): BlockView;
  } & BlockHooks<NoInfer<S>, D, NoInfer<C>>;

export function block<
  const Id extends string,
  const S extends BlockStates = {},
  D extends ScriptData = {},
  C extends BlockDerivations<S, D> = {},
>(id: ObjectId<"block", Id>, options: ObjectOptions<BlockOptions<S, D, C>>) {
  return objectDefinition("block", id, options) as unknown as Omit<
    BlockOptions<S, D, C>,
    "state"
  > & { readonly states?: S } & GameObject<"block", Id>;
}

export function defineBlock<
  const Id extends string,
  const S extends BlockStates = BlockStates,
  D extends ScriptData = {},
>(
  definition: Omit<BlockProperties, "states" | "variants" | "support"> & Support & {
    readonly id: Id;
    readonly states?: S;
    readonly variants?: readonly BlockVariant<NoInfer<S>>[];
  } & BlockScript<D>,
) {
  return definition as typeof definition & Resource<"block">;
}
