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
export type EquipmentSlot = "head" | "chest" | "legs" | "feet" | "offhand";
export type ArmorSlot = Exclude<EquipmentSlot, "offhand">;
export type ItemUseAnimation = "none" | "eat" | "drink" | "bow" | "block" | "crossbow";

export interface ItemEquipmentEvent extends ItemUseEvent {
  readonly slot: EquipmentSlot;
}

/** Native use timing, measured in game ticks. An unspecified duration is instant, or 32 ticks for food. */
export interface ItemUseDefinition {
  readonly durationTicks?: number;
  readonly animation?: ItemUseAnimation;
  readonly cooldownTicks?: number;
}

export interface FoodDefinition {
  readonly nutrition: number;
  readonly saturationModifier?: number;
  readonly alwaysEdible?: boolean;
  /** Vanilla container returned when consumption completes. */
  readonly convertsTo?: `minecraft:${string}`;
}

export interface ArmorDefinition {
  readonly slot: ArmorSlot;
  readonly protection: number;
  /** Shared humanoid armor UV texture. */
  readonly texture: `textures/${string}`;
  /** Optional custom wearable geometry from the same shared model asset directory. */
  readonly geometry?: ItemModelDefinition["geometry"];
  readonly enchantability?: number;
  readonly toughness?: number;
  readonly knockbackResistance?: number;
}
export interface OffhandDefinition {
  readonly slot: "offhand";
}
export type EquipmentDefinition = ArmorDefinition | OffhandDefinition;

/** Shared cuboid geometry exported from Blockbench in Bedrock geometry format. */
export interface ItemModelDefinition {
  readonly geometry: `models/${string}.geo.json`;
  readonly texture?: `textures/${string}`;
}

export interface ItemCallbacks {
  readonly beforeUse?: EventListener<ItemUseEvent & CancelableEvent>;
  readonly onUse?: EventListener<ItemUseEvent>;
  readonly onUseComplete?: EventListener<ItemUseEvent>;
  readonly onConsume?: EventListener<ItemUseEvent>;
  readonly onEquip?: EventListener<ItemEquipmentEvent>;
  readonly onUnequip?: EventListener<ItemEquipmentEvent>;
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
  readonly use?: ItemUseDefinition;
  readonly food?: FoodDefinition;
  readonly equipment?: EquipmentDefinition;
  readonly model?: ItemModelDefinition;
  readonly events?: ItemCallbacks;
}

export function defineItem<const Id extends string>(
  definition: ItemDefinition & { readonly id: Id },
) {
  return definition;
}
