import type { EntityBehavior, EntityBreeding } from "./entity-ai.mts";
export { ai } from "./entity-ai.mts";
export type {
  EntityBehavior,
  EntityBreeding,
  EntityCondition,
  EntityPredicate,
  EntityDecisionContext,
  BehaviorControl,
  TargetFamily,
} from "./entity-ai.mts";
import type { Entity, EntityController } from "./runtime.d.mts";
import type { BehaviorAnimationPose, EntityClientDefinition } from "./entity-visuals.mts";
export type { AnimationContext, AnimationPredicate, AnimationClip, AnimationPlayback, AnimationPose, AnimationState, AnimationController, AnimationEffect, ModelLocator, EntityMaterial, EntityRenderLayer, EntityRendering, EntityClientDefinition } from "./entity-visuals.mts";
export type { AnimationAttachment, AnimationCueContext, BehaviorAnimationPose, BehaviorAnimationCue, VisualNumber } from "./entity-visuals.mts";

/** Cross-platform entity definition. Names belong to the project namespace. */
export interface EntityDefinition {
  id: string;
  health: number;
  size: { width: number; height: number };
  movement?: number;
  attackDamage?: number;
  /** Native pre-damage multiplier by cause. 1 means immune, negative means vulnerable. */
  damageResistance?: Readonly<Partial<Record<import("./game.mts").DamageCause, number>>>;
  followRange?: number;
  breeding?: EntityBreeding;
  gravity?: boolean;
  navigation?: "walk" | "fly" | "swim" | "amphibious";
  canClimb?: boolean;
  spawnable?: boolean;
  behaviors?: EntityBehavior[];
  stateMachine?: EntityStateMachine;
  events?: Record<string, EntityEvent>;
  /** Native sources routed to named events in this definition. */
  triggers?: { hurt?: string; interact?: string };
  /** Called once for each loaded instance. The SDK owns attachment and cleanup. */
  controller?: (entity: Entity) => EntityController;
  /** Optional Java renderer override. Geometry uses the shared client model. */
  java?: { model: "pig" | "geometry"; texture?: string };
  /** Shared model, animation controller, locators, and materials. */
  client?: EntityClientDefinition;
}
/** Each state replaces the entity's active goals; omitted values inherit the base definition. */
export interface EntityState {
  /** Visual pose associated with the synchronized behavior state. */
  animation?: BehaviorAnimationPose;
  movement?: number;
  behaviors?: EntityBehavior[];
  after?: { ticks: number; event: string };
  onEnter?: (entity: Entity) => void;
  onExit?: (entity: Entity) => void;
  onTick?: (entity: Entity) => void;
}
export interface EntityStateMachine {
  initial: string;
  states: Record<string, EntityState>;
}
export interface EntityEvent {
  to?: string;
  from?: string[];
  run?: (entity: Entity) => void;
}
export function defineEntity(definition: EntityDefinition): EntityDefinition {
  return definition;
}
export function defineEntities(...definitions: EntityDefinition[]): EntityDefinition[] {
  return definitions;
}
