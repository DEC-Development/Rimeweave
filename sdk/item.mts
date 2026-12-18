import type { BlockSnapshot, PlayerSnapshot, EventListener, CancelableEvent } from "./events.mts";

export interface ItemSnapshot {
  readonly typeId: string;
  readonly count: number;
}
export interface ItemUseEvent {
  readonly item: ItemSnapshot;
  readonly player: PlayerSnapshot;
}
export interface ItemUseOnBlockEvent extends ItemUseEvent {
  readonly block: BlockSnapshot;
}
export interface ItemHitEntityEvent extends ItemUseEvent {
  readonly target: { readonly id: string; readonly typeId: string };
}
export interface ItemCallbacks {
  readonly beforeUse?: EventListener<ItemUseEvent & CancelableEvent>;
  readonly onUse?: EventListener<ItemUseEvent>;
  readonly onUseOnBlock?: EventListener<ItemUseOnBlockEvent>;
  readonly onHitEntity?: EventListener<ItemHitEntityEvent>;
  readonly onMineBlock?: EventListener<ItemUseOnBlockEvent>;
}

/** Registered inventory item, with optional game-backed use and combat hooks. */
export interface ItemDefinition {
  readonly id: string;
  readonly displayName?: string;
  readonly texture: `textures/${string}`;
  readonly maxStackSize?: number;
  readonly durability?: number;
  readonly handEquipped?: boolean;
  readonly events?: ItemCallbacks;
}

export function defineItem<const Id extends string>(
  definition: ItemDefinition & { readonly id: Id },
) {
  return definition;
}
