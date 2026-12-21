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
export interface BlockVariant<S extends BlockStates = BlockStates> {
  readonly when: { readonly [K in keyof S]?: S[K][number] };
  readonly texture?: `textures/${string}`;
  /** False restores the normal full-block model. */
  readonly model?: BlockModel | false;
  readonly light?: number;
  readonly collision?: BlockBox | false;
  readonly selection?: BlockBox;
  readonly redstone?: { readonly output: number };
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
