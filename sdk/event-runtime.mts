import type {
  EventListener,
  EventName,
  EventSignal,
  GameEventBus,
  GameEvents,
  Unsubscribe,
} from "./events.mts";
import { canonicalDimension } from "./game.mts";

/** Normalize snapshots at the shared boundary for native and mocked sources alike. */
export function normalizeEventDimensions(data: object): object {
  let normalized = data;
  for(const key of ["block","location"] as const){
    const value=(data as Record<string,unknown>)[key];
    if(value&&typeof value==="object"&&"dimensionId" in value&&typeof value.dimensionId==="string"){
      normalized={...normalized,[key]:Object.freeze({...value,dimensionId:canonicalDimension(value.dimensionId)})};
    }
  }
  return normalized;
}

type Listener = (event: object) => unknown;
export type EventSource = {
  supports(name: EventName): boolean;
  subscribe(
    name: EventName,
    dispatch: (data: object, cancel?: () => void, canceled?: boolean) => void,
  ): Unsubscribe;
};

/** The source owns native callbacks. Each event has one subscription per script runtime. */
export function createGameEvents(source: EventSource): GameEventBus & { dispose(): void } {
  const channels = new Map<EventName, { listeners: Set<Listener>; unsubscribe?: Unsubscribe }>();
  let disposed = false;
  function supports(name: EventName) {
    return !disposed && source.supports(name);
  }
  function on<K extends EventName>(name: K, listener: EventListener<GameEvents[K]>): Unsubscribe {
    if (disposed) throw Error("Event runtime already disposed");
    if (!source.supports(name)) throw Error("Event unavailable on this platform: " + name);
    if (typeof listener !== "function") throw TypeError("Event listener must be a function");
    let channel = channels.get(name);
    if (!channel) {
      channel = { listeners: new Set() };
      channels.set(name, channel);
      try {
        const current = channel;
        channel.unsubscribe = source.subscribe(name, (data, cancel, initiallyCanceled = false) => {
          data=normalizeEventDimensions(data);
          let active = true,
            canceled = initiallyCanceled;
          const event = cancel
            ? Object.freeze({
                ...data,
                get canceled() {
                  return canceled;
                },
                cancel() {
                  if (!active)
                    throw Error("Cancellation must happen inside the synchronous event callback");
                  if (!canceled) {
                    cancel();
                    canceled = true;
                  }
                },
              })
            : Object.freeze(data);
          try {
            for (const callback of [...current.listeners]) {
              if (!current.listeners.has(callback)) continue;
              const result: unknown = callback(event);
              if (result && typeof (result as PromiseLike<unknown>).then === "function")
                throw Error("Game event callbacks must be synchronous");
            }
          } finally {
            active = false;
          }
        });
      } catch (error) {
        channels.delete(name);
        throw error;
      }
    }
    const current = channel;
    // Independent registrations stay independent even for the same function.
    const callback: Listener = (event) => listener(event as GameEvents[K]);
    current.listeners.add(callback);
    return () => {
      current.listeners.delete(callback);
      if (!current.listeners.size && channels.get(name) === current) {
        channels.delete(name);
        current.unsubscribe?.();
      }
    };
  }
  function signal<K extends EventName>(name: K): EventSignal<GameEvents[K]> {
    return Object.freeze({
      get supported() {
        return supports(name);
      },
      subscribe(listener: EventListener<GameEvents[K]>) {
        return on(name, listener);
      },
    });
  }
  return {
    entity: Object.freeze({hurt:Object.freeze({before:signal("entity.hurt.before"),after:signal("entity.hurt.after")}),death:signal("entity.death"),load:signal("entity.load"),spawn:signal("entity.spawn"),unload:signal("entity.unload")}),
    player: Object.freeze({ join: signal("player.join"), leave: signal("player.leave") }),
    block: Object.freeze({
      place:Object.freeze({after:signal("block.place.after")}),
      break: Object.freeze({
        before: signal("block.break.before"),
        after: signal("block.break.after"),
      }),
      interact: Object.freeze({before:signal("block.interact.before")}),
    }),
    item: Object.freeze({use:Object.freeze({before:signal("item.use.before"),after:signal("item.use.after")})}),
    system: Object.freeze({ tick: signal("system.tick") }),
    supports,
    on,
    dispose() {
      disposed = true;
      for (const channel of channels.values()) {
        channel.listeners.clear();
        channel.unsubscribe?.();
      }
      channels.clear();
    },
  };
}
