import type { Entity } from "./runtime.d.mts";
import type { EventListener } from "./events.mts";
import type { AttributeBonus } from "./attributes.mts";
import type { EquipmentSlot } from "./item.mts";
export type EnchantmentSlot = "mainhand" | EquipmentSlot;
export type EnchantmentTarget =
  | "sword"
  | "axe"
  | "pickaxe"
  | "shovel"
  | "hoe"
  | "bow"
  | "crossbow"
  | "head"
  | "chest"
  | "legs"
  | "feet";
export interface EnchantmentEvent {
  readonly entity: Entity;
  readonly slot: EnchantmentSlot;
  readonly level: number;
  readonly enchantment: EnchantmentDefinition;
}
export interface EnchantmentHitEvent extends EnchantmentEvent {
  readonly target: Entity;
  readonly damage: number;
}
export interface EnchantmentCallbacks {
  readonly onApply?: EventListener<EnchantmentEvent>;
  readonly onRemove?: EventListener<EnchantmentEvent>;
  readonly onEquip?: EventListener<EnchantmentEvent>;
  readonly onUnequip?: EventListener<EnchantmentEvent>;
  /** Successful melee damage while the enchanted weapon is held. */
  readonly onHit?: EventListener<EnchantmentHitEvent>;
}
export interface EnchantmentDefinition {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  readonly id: string;
  readonly displayName?: string;
  readonly target: EnchantmentTarget;
  readonly maxLevel: number;
  readonly weight?: number;
  readonly anvilCost?: number;
  readonly treasure?: boolean;
  readonly curse?: boolean;
  readonly modifiers?: readonly AttributeBonus[];
  readonly events?: EnchantmentCallbacks;
}
export function defineEnchantment<const Id extends string>(
  definition: EnchantmentDefinition & { readonly id: Id },
) {
  return definition;
}
export interface EnchantmentLevel {
  readonly id: string;
  readonly level: number;
}
export interface EnchantmentAPI {
  /** Omitting the slot uses the enchantment's natural equipment slot. */
  apply(
    entity: Entity,
    definition: EnchantmentDefinition,
    level: number,
    slot?: EnchantmentSlot,
  ): boolean;
  remove(entity: Entity, definition: EnchantmentDefinition, slot?: EnchantmentSlot): boolean;
  get(entity: Entity, definition: EnchantmentDefinition, slot?: EnchantmentSlot): number;
  list(entity: Entity, slot?: EnchantmentSlot): readonly EnchantmentLevel[];
}
