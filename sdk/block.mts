import type {
  BlockBreakEvent,
  BlockSnapshot,
  CancelableEvent,
  PlayerSnapshot,
  EventListener,
} from "./events.mts";

export interface BlockPlacedEvent {
  readonly block: BlockSnapshot;
  readonly previousTypeId: string;
}
export interface BlockInteractedEvent {
  readonly block: BlockSnapshot;
  readonly player: PlayerSnapshot;
}
export interface BlockCallbacks {
  readonly onPlace?: EventListener<BlockPlacedEvent>;
  readonly onInteract?: EventListener<BlockInteractedEvent>;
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
  readonly events?: BlockCallbacks;
}

export function defineBlock<const Id extends string>(
  definition: BlockDefinition & { readonly id: Id },
) {
  return definition;
}
