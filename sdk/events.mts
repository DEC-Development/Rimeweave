export interface PlayerSnapshot {
  readonly id: string;
  readonly name: string;
}

import type { DimensionId } from "./game.mts";

export interface BlockSnapshot {
  readonly typeId: string;
  readonly dimensionId: DimensionId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface BlockBreakEvent {
  readonly player: PlayerSnapshot;
  readonly block: BlockSnapshot;
}

export interface CancelableEvent {
  readonly canceled: boolean;
  cancel(): void;
}
export interface EntitySnapshot { readonly id: string; readonly typeId: string; }
export interface EntityDamageEvent {
  readonly entity: EntitySnapshot;
  readonly source?: EntitySnapshot;
  /** Damage reported by the platform at this event phase. */
  readonly amount: number;
  readonly cause: string;
}
export interface EntityDeathEvent {
  readonly entity: EntitySnapshot;
  readonly source?: EntitySnapshot;
  readonly cause: string;
  /** Snapshot for handlers that run after the dying entity is no longer accessible. */
  readonly position?: import("./game.mts").Vector3;
  readonly dimensionId?: DimensionId;
  readonly tags?: readonly string[];
}

export interface GameEvents {
  "player.join": { readonly player: PlayerSnapshot };
  "player.leave": { readonly player: PlayerSnapshot };
  "block.break.before": BlockBreakEvent & CancelableEvent;
  "block.break.after": BlockBreakEvent;
  "block.interact.before": BlockInteractedEvent & CancelableEvent;
  /** Before native item use (Java: right-click item in the air). Use on blocks is a separate interaction. */
  "item.use.before": ItemUseEvent & CancelableEvent;
  "item.use.after": ItemUseEvent;
  "entity.hurt.before": EntityDamageEvent & CancelableEvent;
  "entity.hurt.after": EntityDamageEvent;
  "entity.death": EntityDeathEvent;
  "entity.load": { readonly entity: EntitySnapshot };
  "entity.spawn": { readonly entity: EntitySnapshot };
  "entity.unload": { readonly entity: EntitySnapshot };
  "block.place.after": { readonly player: PlayerSnapshot; readonly block: BlockSnapshot };
  /** Once per script tick. The counter starts at 1 for each active subscription period. */
  "system.tick": { readonly tick: number };
}

export type EventName = keyof GameEvents;
/** Returning a Promise is invalid because game hooks finish synchronously. */
export type EventListener<T> = (event: T) => void | undefined;
export type Unsubscribe = () => void;

/** A discoverable, typed event source for a specific game behavior. */
export interface EventSignal<T> {
  readonly supported: boolean;
  subscribe(listener: EventListener<T>): Unsubscribe;
}

export interface GameEventBus {
  readonly entity: {
    readonly hurt: { readonly before: EventSignal<GameEvents["entity.hurt.before"]>; readonly after: EventSignal<GameEvents["entity.hurt.after"]> };
    readonly death: EventSignal<GameEvents["entity.death"]>;
    readonly load: EventSignal<GameEvents["entity.load"]>;
    readonly spawn: EventSignal<GameEvents["entity.spawn"]>;
    readonly unload: EventSignal<GameEvents["entity.unload"]>;
  };
  readonly player: {
    readonly join: EventSignal<GameEvents["player.join"]>;
    readonly leave: EventSignal<GameEvents["player.leave"]>;
  };
  readonly block: {
    readonly place: { readonly after: EventSignal<GameEvents["block.place.after"]> };
    readonly break: {
      readonly before: EventSignal<GameEvents["block.break.before"]>;
      readonly after: EventSignal<GameEvents["block.break.after"]>;
    };
    readonly interact: { readonly before: EventSignal<GameEvents["block.interact.before"]> };
  };
  readonly item: { readonly use: { readonly before:EventSignal<GameEvents["item.use.before"]>; readonly after:EventSignal<GameEvents["item.use.after"]> } };
  readonly system: {
    readonly tick: EventSignal<GameEvents["system.tick"]>;
  };
  supports(name: EventName): boolean;
  on<K extends EventName>(name: K, listener: EventListener<GameEvents[K]>): Unsubscribe;
}
import type { ItemUseEvent } from "./item.mts";
import type { BlockInteractedEvent } from "./block.mts";
