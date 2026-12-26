import type { Entity, EntityController } from "./runtime.d.mts";
import type { EntityProperties, EntityBehavior } from "./entity.mts";
import type { BehaviorAnimationPose, EntityClientDefinition } from "./entity-visuals.mts";

/** Native output shared by all backends and the runtime event bridge. */
export interface EntityPlan extends EntityProperties {
  spawn?: {
    category: "monster" | "creature" | "water_creature" | "ambient";
    groups: readonly { tag: string; weight: number; min: number; max: number; light?: readonly [number, number]; height?: readonly [number, number]; medium?: "land" | "water" | "lava";
      chance?: number; distance?: readonly [number,number]; exposure?: "surface" | "underground";
      density?: {surface?: number; underground?: number}; peaceful?: boolean; excludedFloor?: readonly string[] }[];
  };
  onMeleeHit?(entity: Entity): void;
  stateMachine?: EntityStateMachine;
  parallelActions?: Record<string, ParallelActionPlan>;
  events?: Record<string, EntityEvent>;
  /** Native sources routed to named events in this definition. */
  triggers?: { hurt?: string; interact?: string };
  /** Called once for each loaded instance. The SDK owns attachment and cleanup. */
  controller?: (entity: Entity, resources: import("./scope.mts").EntityResources) => EntityController;
  /** Shared model, animation controller, locators, and materials. */
  client?: EntityClientDefinition;
}
/** Each state replaces the entity's active goals; omitted values inherit the base definition. */
export interface EntityState {
  /** Gameplay clock, also available on entities without a client model. */
  timeline?: readonly import("./entity-visuals.mts").BehaviorAnimationCue[];
  /** Visual pose associated with the synchronized behavior state. */
  animation?: BehaviorAnimationPose;
  movement?: number;
  behaviors?: EntityBehavior[];
  after?: { ticks: number; event: string };
  run?: (entity: Entity & import("./script.mts").TickScope) => import("./script.mts").ScriptResult;
  onEnter?: (entity: Entity) => void;
  onExit?: (entity: Entity) => void;
  onTick?: (entity: Entity) => void;
}
export interface ParallelActionPlan {
  channel: string;
  duration?: number;
  next?: string;
  state: EntityState;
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
