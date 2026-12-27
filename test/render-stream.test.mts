import test from "node:test";
import assert from "node:assert/strict";
import { createSurfaceStream } from "../lib/platforms/bedrock/runtime/surface-stream.mts";

function setup() {
  const jobs = new Map<number, Array<() => void>>();
  const clock = {
    currentTick: 0,
    runTimeout(fn: () => void, delay: number) {
      const tick = this.currentTick + delay;
      const batch = jobs.get(tick) ?? [];
      jobs.set(tick, batch);
      return batch.push(fn);
    },
  };
  const submit = createSurfaceStream(clock);
  function tick(n: number) {
    clock.currentTick = n;
    for (const job of jobs.get(n) ?? []) job();
    jobs.delete(n);
  }
  return { submit, tick, clock };
}

test("stationary gate retains every tile across late updates without a full-frame burst", () => {
  const { submit, tick, clock } = setup();
  const tiles = Array.from({ length: 224 }, (_, i) => [i]);
  const expires = new Map<number, number>();
  const emissions: number[] = [];
  for (let t = 0; t < 200; t++) {
    let count = 0;
    tick(t);
    if (t % 2 === 0 && t !== 32 && t !== 116) {
      submit(
        "me:gate",
        "origin",
        tiles,
        2,
        ([id], life) => {
          const now = clock.currentTick;
          emissions[now] = (emissions[now] ?? 0) + 1;
          expires.set(id, now + life * 20);
        },
        () => true,
      );
    }
    for (const end of expires.values()) if (end > t) count++;
    if (t >= 1) assert.equal(count, tiles.length, "active tiles at tick " + t);
  }
  assert.equal(Math.max(...emissions.filter(Number.isFinite)), 112);
  assert.deepEqual(emissions.slice(10, 20), Array(10).fill(56));
  assert.deepEqual(emissions.slice(36, 46), Array(10).fill(56));
});

test("changed tiles refresh immediately, queued output cannot cross viewers or dimensions", () => {
  const { submit, tick } = setup();
  const tiles = Array.from({ length: 64 }, (_, i) => [i]);
  const sent: number[] = [];
  const send = ([n]: number[]) => sent.push(n);
  submit("a", "A", tiles, 2, send, () => true);
  submit("a", "B", [[80]], 2, send, () => true);
  submit("b", "A", tiles, 2, send, () => false);
  tick(1);
  assert.equal(sent.length, 65);
  tick(2);
  submit("a", "B", [[80]], 2, send, () => true);
  tick(4);
  submit("a", "B", [[90]], 2, send, () => true);
  assert.equal(sent.at(-1), 90);
});
