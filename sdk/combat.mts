import type { DamageCause } from "./game.mts";
import type { Entity } from "./runtime.d.mts";
import type { EventListener, Unsubscribe } from "./events.mts";

export type DamageCategory = "physical" | "magic" | "other";
export interface DamageTypeDefinition {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  readonly id: string;
  readonly category: DamageCategory;
  /** Native damage cause used on editions without custom damage registries. */
  readonly cause?: DamageCause;
}
export function validateDamageType(type: DamageTypeDefinition) {
  if (
    !type ||
    typeof type.id !== "string" ||
    !/^[a-z][a-z0-9_]{0,63}$/.test(type.id) ||
    !["physical", "magic", "other"].includes(type.category) ||
    (type.cause !== undefined &&
      !["generic", "melee", "projectile", "magic", "fire", "fall", "explosion"].includes(
        type.cause,
      ))
  )
    throw Error("Invalid damage type: " + type?.id);
}
export function defineDamageType<const Id extends string>(
  definition: DamageTypeDefinition & { readonly id: Id },
) {
  return definition;
}
export interface CriticalHit {
  readonly chance: number;
  readonly multiplier?: number;
}
export interface DamageRequest {
  readonly type: DamageTypeDefinition;
  readonly amount: number;
  readonly source?: Entity;
  readonly critical?: CriticalHit;
}
export interface CombatDamageEvent {
  readonly target: Entity;
  readonly source?: Entity;
  readonly type: DamageTypeDefinition;
  readonly baseAmount: number;
  readonly critical: boolean;
  readonly amount: number;
}
export interface BeforeCombatDamage extends CombatDamageEvent {
  readonly canceled: boolean;
  setAmount(amount: number): void;
  cancel(): void;
}
export interface DamageResult extends CombatDamageEvent {
  readonly canceled: boolean;
  readonly applied: boolean;
  /** Health actually lost, if the target's health was readable across the native operation. */
  readonly healthLost?: number;
}
export interface CombatSignal<T> {
  subscribe(listener: EventListener<T>): Unsubscribe;
}
export interface CombatAPI {
  readonly beforeDamage: CombatSignal<BeforeCombatDamage>;
  readonly afterDamage: CombatSignal<DamageResult>;
  /** Applies the registered damage through the game engine after SDK calculation. */
  deal(target: Entity, request: DamageRequest): DamageResult;
  /** 0 = no resistance, 1 = immune; negative values increase damage. */
  setResistance(
    target: Entity,
    type: DamageCategory | DamageTypeDefinition,
    resistance: number,
  ): void;
  getResistance(target: Entity, type: DamageCategory | DamageTypeDefinition): number;
}
