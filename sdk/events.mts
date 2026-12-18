export interface PlayerSnapshot {
  readonly id: string;
  readonly name: string;
}

export interface BlockSnapshot {
  readonly typeId: string;
  readonly dimensionId: string;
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

export interface GameEvents {
  "player.join": { readonly player: PlayerSnapshot };
  "player.leave": { readonly player: PlayerSnapshot };
  "block.break.before": BlockBreakEvent & CancelableEvent;
  "block.break.after": BlockBreakEvent;
  "block.interact.before": BlockInteractedEvent & CancelableEvent;
  /** Before native item use (Java: right-click item in the air). Use on blocks is a separate interaction. */
  "item.use.before": ItemUseEvent & CancelableEvent;
  "item.use.after": ItemUseEvent;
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
  readonly player: {
    readonly join: EventSignal<GameEvents["player.join"]>;
    readonly leave: EventSignal<GameEvents["player.leave"]>;
  };
  readonly block: {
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
