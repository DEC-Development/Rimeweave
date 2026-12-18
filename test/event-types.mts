import type { GameEventBus, Unsubscribe } from "../sdk/events.mts";

// Compile-only contract checks. The API must infer payloads without casts or generic arguments.
export function checkEventTypes(events: GameEventBus): Unsubscribe {
  events.player.join.subscribe(({ player }) => {
    const name: string = player.name;
    void name;
  });
  events.block.break.before.subscribe((event) => event.cancel());
  events.block.break.after.subscribe((event) => {
    const coordinate: number = event.block.x;
    void coordinate;
    // @ts-expect-error A completed action cannot be canceled.
    event.cancel();
  });
  // @ts-expect-error Cancellation must remain synchronous.
  events.block.break.before.subscribe(async (event) => event.cancel());
  // @ts-expect-error Invalid event name must be rejected by the compiler.
  events.on("player.unknown", () => {});
  return events.system.tick.subscribe(({ tick }) => {
    const count: number = tick;
    void count;
  });
}
