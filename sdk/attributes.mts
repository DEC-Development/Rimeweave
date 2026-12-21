import type { Entity } from "./runtime.d.mts";
import type { EventListener, Unsubscribe } from "./events.mts";

export const nativeAttributes = {
  maxHealth: "maxHealth",
  movementSpeed: "movementSpeed",
  attackDamage: "attackDamage",
  attackSpeed: "attackSpeed",
  armor: "armor",
  armorToughness: "armorToughness",
  knockbackResistance: "knockbackResistance",
  followRange: "followRange",
  luck: "luck",
} as const;
export type NativeAttribute = keyof typeof nativeAttributes;
export interface AttributeDefinition {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  readonly id: string;
  readonly defaultValue: number;
  readonly min?: number;
  readonly max?: number;
}
export type AttributeRef = NativeAttribute | AttributeDefinition;
export type AttributeOperation = "add" | "multiplyBase" | "multiplyTotal";
export interface AttributeModifier {
  readonly id: string;
  readonly operation: AttributeOperation;
  readonly amount: number;
}
/** Per-level modifier; the amount is multiplied by the effect's stack count or enchantment level. */
export interface AttributeBonus {
  readonly attribute: AttributeRef;
  readonly operation: AttributeOperation;
  readonly amount: number;
}
export interface AttributeSnapshot {
  readonly base: number;
  readonly value: number;
  readonly writable: boolean;
}
export interface AttributeChangeEvent {
  readonly entity: Entity;
  readonly attribute: AttributeRef;
  readonly previous: AttributeSnapshot;
  readonly current: AttributeSnapshot;
}
export interface AttributeAPI {
  get(entity: Entity, attribute: AttributeRef): AttributeSnapshot | undefined;
  setBase(entity: Entity, attribute: AttributeRef, value: number): void;
  setModifier(entity: Entity, attribute: AttributeRef, modifier: AttributeModifier): void;
  removeModifier(entity: Entity, attribute: AttributeRef, id: string): void;
  readonly changed: { subscribe(listener: EventListener<AttributeChangeEvent>): Unsubscribe };
}
export function defineAttribute<const Id extends string>(
  definition: AttributeDefinition & { readonly id: Id },
) {
  return definition;
}
