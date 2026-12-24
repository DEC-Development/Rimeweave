import type { BlockProperties, BlockScript, ContainerSlotChangeEvent } from "./block.mts";
import type {
  ItemProperties,
  ItemEvents,
  ItemUseDefinition,
  ProjectileDefinition,
  ProjectileCallbacks,
} from "./item.mts";

import type { BlockSnapshot, PlayerSnapshot, EventListener } from "./events.mts";
import type { DataStore, Inventory, Dimension, Vector3 } from "./game.mts";

export interface BlockSource extends BlockSnapshot {
  readonly dimension: Dimension;
  readonly position: Vector3;
  readonly redstonePower: number;
  readonly data: DataStore | undefined;
  readonly inventory: Inventory | undefined;
}
export interface BlockCallbacks extends Pick<
  BlockScript<{}>,
  "beforeBreak" | "beforeInteract" | "afterBreak"
> {
  onPlace?: EventListener<{ block: BlockSource; previousTypeId: string }>;
  onInteract?: EventListener<{ block: BlockSource; player: PlayerSnapshot }>;
  onTick?: EventListener<{ block: BlockSource }>;
  onRandomTick?: EventListener<{ block: BlockSource }>;
  onContainerChange?: EventListener<ContainerSlotChangeEvent>;
}
export type ItemCallbacks = { [K in keyof ItemEvents]?: EventListener<ItemEvents[K]> };

/** Internal native registration plans. Only the compiler and event bridge consume these. */
export interface BlockPlan extends BlockProperties {
  readonly blockEntity?: { initialData?: Readonly<Record<string, import("./game.mts").DataValue>> };
  readonly events?: BlockCallbacks;
}
export interface ItemPlan extends ItemProperties {
  readonly javaRules?: {brew?:string; chance?:{min:number;max:number};repair?:Record<string,number>};
  readonly use?: ItemUseDefinition & { cooldownTicks?: number };
  readonly events?: ItemCallbacks;
}
export type ProjectilePlan = Omit<ProjectileDefinition, keyof ProjectileCallbacks> & {
  readonly events?: ProjectileCallbacks;
};
