import type { Entity } from "./runtime.d.mts";
import type { EventListener } from "./events.mts";
import type { AttributeBonus } from "./attributes.mts";
export type EffectCategory = "beneficial" | "harmful" | "neutral";
/** replace resets level/time; refresh keeps the greater level/time; extend adds time; stack adds levels up to maxStacks and refreshes time. */
export type EffectStacking = "replace" | "refresh" | "extend" | "stack";
export interface EffectSnapshot {
  readonly id: string;
  readonly stacks: number;
  readonly remainingTicks: number;
}
export interface EffectEvent {
  readonly entity: Entity;
  readonly effect: EffectSnapshot;
  readonly source?: Entity;
}
export interface EffectRefreshEvent extends EffectEvent {
  readonly previous: EffectSnapshot;
}
export interface EffectRemoveEvent extends EffectEvent {
  readonly reason: "expired" | "removed" | "native" | "death";
}
export interface EffectCallbacks {
  readonly onApply?: EventListener<EffectEvent>;
  readonly onRefresh?: EventListener<EffectRefreshEvent>;
  readonly onRemove?: EventListener<EffectRemoveEvent>;
  readonly onTick?: EventListener<EffectEvent>;
}
export interface EffectDefinition {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  readonly id: string;
  readonly displayName?: string;
  readonly category?: EffectCategory;
  readonly color?: number;
  readonly icon?: `textures/${string}`;
  readonly durationTicks: number;
  readonly stacking?: EffectStacking;
  readonly maxStacks?: number;
  readonly modifiers?: readonly AttributeBonus[];
  readonly tickInterval?: number;
  readonly events?: EffectCallbacks;
}
export function defineEffect<const Id extends string>(
  definition: EffectDefinition & { readonly id: Id },
) {
  return definition;
}
export interface EffectApplyOptions {
  readonly durationTicks?: number;
  readonly stacks?: number;
  readonly source?: Entity;
}
export interface EffectAPI {
  apply(
    entity: Entity,
    definition: EffectDefinition,
    options?: EffectApplyOptions,
  ): EffectSnapshot | undefined;
  get(entity: Entity, definition: EffectDefinition): EffectSnapshot | undefined;
  list(entity: Entity): readonly EffectSnapshot[];
  remove(entity: Entity, definition: EffectDefinition): boolean;
}
