import type { GameEventBus } from "./events.mts";
export type {
  BlockDefinition,
  BlockCallbacks,
  BlockPlacedEvent,
  BlockInteractedEvent,
} from "./block.mts";
export type {
  ItemDefinition,
  ItemSnapshot,
  ItemCallbacks,
  ItemUseEvent,
  ItemUseOnBlockEvent,
  ItemHitEntityEvent,
  ItemEquipmentEvent,
  EquipmentSlot,
  ArmorSlot,
  EquipmentDefinition,
  ArmorDefinition,
  FoodDefinition,
  ItemUseDefinition,
  ItemModelDefinition,
  ItemUseAnimation,
} from "./item.mts";
import type { ParticleAPI } from "./particles.mts";
export type {
  ParticleAPI,
  ParticleId,
  ParticleLocation,
  ParticleEffect,
  ParticleDefinition,
  ParticleExpressionContext,
  ParticleExpression,
  ParticleVariables,
} from "./particles.mts";
export declare const particles: ParticleAPI;
export type {
  GameEventBus,
  GameEvents,
  EventName,
  EventSignal,
  EventListener,
  Unsubscribe,
  PlayerSnapshot,
  BlockSnapshot,
  BlockBreakEvent,
  CancelableEvent,
} from "./events.mts";
export declare const events: GameEventBus;

export interface Entity {
  readonly id: string;
  readonly typeId: string;
  /** Native server state; undefined for entities without an SDK state machine. */
  readonly state: string | undefined;
  /** Requests a native event. Effects may become visible on the next tick. */
  triggerEvent(event: string): void;
}
export interface EntityLocation {
  x: number;
  y: number;
  z: number;
  dimension: "overworld" | "nether" | "end";
}
/** A player currently connected to the server. */
export interface Player {
  readonly id: string;
  readonly name: string;
  sendMessage(message: string): void;
  runCommand(command: string): void;
}
export declare const world: {
  sendMessage(message: string): void;
  getPlayers(): Player[];
  /** Spawn an entity into a loaded dimension. Platform support varies. */
  spawnEntity(typeId: string, location: EntityLocation): Entity;
  /** Spawn a particle effect by its namespaced Bedrock-format identifier. */
  spawnParticle: ParticleAPI["spawn"];
  /** Loaded entities of a namespaced type, across loaded dimensions. */
  getEntities(typeId: string): Entity[];
};
export interface EntityController {
  onAttach?(): void;
  onTick?(): void;
  onStateChange?(previous: string | undefined, current: string | undefined): void;
  onEvent?(eventId: string): void;
  /** Also runs when the entity unloads or the binding is disposed. */
  onDetach?(): void;
}
export declare const entities: {
  /** Creates one controller per loaded instance. Returns a function to dispose this binding. */
  bind(typeId: string, factory: (entity: Entity) => EntityController): () => void;
  /** Disposes every binding owned by this script runtime. */
  dispose(): void;
};
export declare const system: {
  runInterval(callback: () => void, ticks: number): number;
  clearRun(handle: number): void;
};
