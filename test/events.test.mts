import test from "node:test";
import assert from "node:assert/strict";
import { createGameEvents, type EventSource } from "../sdk/event-runtime.mts";
import type { GameEvents } from "../sdk/events.mts";

test("event subscriptions share a native listener and cancellation expires after dispatch", () => {
  let dispatch: Parameters<EventSource["subscribe"]>[1] | undefined;
  let subscriptions = 0,
    unsubscriptions = 0;
  const events = createGameEvents({
    supports: (name) => name === "block.break.before",
    subscribe(_name, listener) {
      subscriptions++;
      dispatch = listener;
      return () => {
        unsubscriptions++;
        dispatch = undefined;
      };
    },
  });
  let received: GameEvents["block.break.before"] | undefined;
  let canceled = 0;
  assert.equal(events.block.break.before.supported, true);
  const stopFirst = events.block.break.before.subscribe((event) => {
    received = event;
    event.cancel();
  });
  const stopSecond = events.on("block.break.before", (event) => {
    assert.equal(event.canceled, true);
    event.cancel();
  });
  assert.equal(subscriptions, 1);
  dispatch!(
    {
      player: { id: "p", name: "Alex" },
      block: { typeId: "minecraft:stone", dimensionId: "minecraft:overworld", x: 0, y: 0, z: 0 },
    },
    () => canceled++,
  );
  assert.equal(canceled, 1);
  assert.equal(received!.block.dimensionId,"overworld");
  assert.throws(() => received!.cancel(), /synchronous/);
  stopFirst();
  stopFirst();
  assert.equal(unsubscriptions, 0);
  stopSecond();
  assert.equal(unsubscriptions, 1);
  assert.equal(events.block.break.after.supported, false);
  assert.throws(() => events.block.break.after.subscribe(() => {}), /unavailable/);
  events.on("block.break.before", () => {});
  events.dispose();
  assert.equal(unsubscriptions, 2);
  assert.equal(events.supports("block.break.before"), false);
  assert.equal(events.block.break.before.supported, false);
});
