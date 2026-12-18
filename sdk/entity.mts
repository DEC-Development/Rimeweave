import type { Entity, EntityController } from "./runtime.d.mts";

/** Cross-platform entity definition. Names belong to the project namespace. */
export interface EntityDefinition {
  id: string;
  health: number;
  size: { width: number; height: number };
  movement?: number;
  gravity?: boolean;
  spawnable?: boolean;
  behaviors?: EntityBehavior[];
  stateMachine?: EntityStateMachine;
  events?: Record<string, EntityEvent>;
  /** Native sources routed to named events in this definition. */
  triggers?: { hurt?: string; interact?: string };
  /** Called once for each loaded instance. The SDK owns attachment and cleanup. */
  controller?: (entity: Entity) => EntityController;
  /** Java 1.21.1 renderer selection. Texture is a Minecraft resource location. */
  java?: { model: "pig"; texture?: string };
  /** Bedrock client asset identifiers; provide the actual assets in native/resource. */
  client?: {
    texture: string;
    geometry: string;
    material?: string;
    renderController?: string;
    /** Aliases to Bedrock animation or animation-controller identifiers. */
    animations?: Record<string, string>;
    /** Ordered animation aliases; optional Molang expressions control their weight. */
    animate?: (string | Record<string, string>)[];
  };
}
/** Each state replaces the entity's active goals; omitted values inherit the base definition. */
export interface EntityState {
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
/** Goals are evaluated by the game in ascending priority order. */
export type EntityBehavior =
  | { kind: "wander"; priority: number; speedMultiplier?: number }
  | { kind: "lookAtPlayer"; priority: number; distance?: number; probability?: number };
export function defineEntity(definition: EntityDefinition): EntityDefinition {
  return definition;
}
export function defineEntities(...definitions: EntityDefinition[]): EntityDefinition[] {
  return definitions;
}
