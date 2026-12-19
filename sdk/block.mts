import type {
  BlockBreakEvent,
  BlockSnapshot,
  CancelableEvent,
  PlayerSnapshot,
  EventListener,
} from "./events.mts";
import type { ContainerScreen } from "./ui/container.mts";
import type { InventoryStack } from "./game.mts";

export interface BlockPlacedEvent {
  readonly block: BlockSnapshot;
  readonly previousTypeId: string;
}
export interface BlockInteractedEvent {
  readonly block: BlockSnapshot;
  readonly player: PlayerSnapshot;
}
export type BlockStateValue = string | number | boolean;
export type BlockStates = Readonly<Record<string, readonly BlockStateValue[]>>;
export interface BlockBox { readonly from: readonly [number,number,number]; readonly to: readonly [number,number,number]; }
export interface BlockVariant {
  readonly when: Readonly<Record<string,BlockStateValue>>;
  readonly texture: `textures/${string}`;
}
export interface BlockTickEvent { readonly block: BlockSnapshot; }
export interface ContainerSlotChangeEvent {
  readonly block: BlockSnapshot;
  readonly slot: number;
  readonly previous?: InventoryStack;
  readonly current?: InventoryStack;
  readonly player?: PlayerSnapshot;
}
export interface BlockCallbacks {
  readonly onRandomTick?: EventListener<BlockTickEvent>;
  readonly onPlace?: EventListener<BlockPlacedEvent>;
  readonly onInteract?: EventListener<BlockInteractedEvent>;
  readonly onContainerChange?: EventListener<ContainerSlotChangeEvent>;
  readonly beforeInteract?: EventListener<BlockInteractedEvent & CancelableEvent>;
  readonly beforeBreak?: EventListener<BlockBreakEvent & CancelableEvent>;
  readonly afterBreak?: EventListener<BlockBreakEvent>;
}

/** A registered cubic block and its matching inventory item. */
export interface BlockDefinition {
  readonly id: string;
  readonly displayName?: string;
  readonly texture: `textures/${string}`;
  readonly destroyTime?: number;
  readonly explosionResistance?: number;
  readonly light?: number;
  readonly dropsSelf?: boolean;
  /** The first value in each state declaration is the default. */
  readonly states?: BlockStates;
  readonly variants?: readonly BlockVariant[];
  /** Block-local collision and selection extents in pixels within a 16³ block. */
  readonly collision?: BlockBox | false;
  readonly selection?: BlockBox;
  readonly redstone?: { readonly output: number };
  readonly craftingTable?: { readonly title: string };
  readonly container?: { readonly rows: 1 | 2 | 3 | 4 | 5 | 6; readonly title?: string; readonly screen?: ContainerScreen };
  readonly events?: BlockCallbacks;
}

export function defineBlock<const Id extends string>(
  definition: BlockDefinition & { readonly id: Id },
) {
  return definition;
}
