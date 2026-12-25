import test from "node:test";
import assert from "node:assert/strict";
import { captureMotion, defineHitboxes, restoreMotion, spatial } from "../sdk/spatial.mts";
import { Scope } from "../sdk/scope.mts";
import { defineTimeline } from "../sdk/timeline.mts";
import { createParticleQueue } from "../sdk/particle-manager.mts";
import type { ParticleId } from "../sdk/particles.mts";
import { defineMultiblock } from "../sdk/multiblock.mts";
import { vec, type Vector3, type WorldBlock } from "../sdk/game.mts";
import { createGameAccess } from "../sdk/game-runtime.mts";

test("local hitboxes support rotation, ordered hits, finite rays, and native occlusion", () => {
  const shapes = defineHitboxes({
    left: spatial.box([0, 0, 0], [0.5, 1, 1]),
    right: spatial.box([0.5, 0, 0], [1, 1, 1]),
  });
  const ray = { origin: vec.of(10.75, 3.5, 8), direction: vec.of(0, 0, 2), distance: 3 };
  const transform = { position: vec.of(10, 3, 10) };
  const hit = shapes.raycast(ray, transform)!;
  assert.equal(hit.id, "right");
  assert.equal(hit.distance, 2);
  assert.deepEqual(hit.localPosition, vec.of(0.75, 0.5, 0));
  assert.equal(shapes.raycast({ ...ray, distance: 1.9 }, transform), undefined);
  assert.equal(shapes.raycast(ray, transform, {
    raycastBlock: () => ({ distance: 1, position: vec.of(10, 3, 9), block: {
      typeId: "minecraft:stone", position: vec.of(10, 3, 9), states: {},
    } }),
  }), undefined);
  assert.equal(shapes.raycast({
    origin: vec.of(8, 3.5, 10.75), direction: vec.of(1, 0, 0), distance: 3,
  }, { ...transform, yaw: 90 })?.id, "right");
  const orb = defineHitboxes({ orb: spatial.sphere([0, 0, 0], 1) });
  assert.equal(orb.raycast({ origin: vec.of(0, 0, 0), direction: vec.of(0, 1, 0), distance: 1 },
    { position: vec.of(0, 0, 0) })?.distance, 0);
  assert.deepEqual(shapes.overlapSphere(vec.of(10.5, 3.5, 10.5), 0.1, transform), ["left", "right"]);
  assert.deepEqual(shapes.overlapSphere(vec.of(9.5, 3.5, 10.75), 0, { ...transform, yaw: 90 }), ["right"]);
  assert.throws(() => shapes.raycast({ ...ray, direction: vec.of(0, 0, 0) }, transform));
});

test("particle queues reserve emitter lifetimes, prioritize work, and enforce per-tick quotas", () => {
  const dispatched: string[] = [];
  const queue = createParticleQueue({ spawn(effect: ParticleId | { id: ParticleId }) {
    dispatched.push(typeof effect === "string" ? effect : effect.id);
  } }, { maxParticles: 10, maxEmittersPerTick: 1 });
  const location = { dimension: "overworld", x: 0, y: 0, z: 0 } as const;
  assert.equal(queue.schedule("test:low", location, { particles: 6, lifetimeTicks: 2 }), true);
  assert.equal(queue.schedule("test:high", location, { particles: 6, lifetimeTicks: 2, priority: 1 }), true);
  assert.equal(queue.schedule("test:second", location, { particles: 4, lifetimeTicks: 2 }), true);
  queue.tick(1);
  queue.tick(1);
  assert.deepEqual(dispatched, ["test:high"]);
  assert.equal(queue.schedule("test:too_large_now", location, { particles: 8, lifetimeTicks: 1 }), false);
  queue.tick(2);
  assert.deepEqual(dispatched, ["test:high", "test:second"]);
  queue.tick(3);
  assert.equal(queue.stats.reserved, 4);
  queue.tick(4);
  assert.equal(queue.stats.reserved, 0);
  assert.equal(queue.stats.dropped, 2);
  queue.schedule("test:cancel", location, { particles: 2, lifetimeTicks: 1 });
  queue.clearPending();
  assert.equal(queue.stats.reserved, 0);
});

test("multiblock placement preflights loaded cells and rolls back partial native writes", () => {
  const structure = defineMultiblock([
    { offset: [0, 0, 0], typeId: "test:base" },
    { offset: [1, 0, 0], typeId: "test:part" },
  ]);
  const origin = vec.of(3, 4, 5);
  const parts = structure.locations(origin, 90);
  const key = (p: Vector3) => [p.x, p.y, p.z].join(",");
  const blocks = new Map<string, WorldBlock>(parts.map(({ position }) =>
    [key(position), { position, typeId: "minecraft:air", states: {} }]));
  let fail = true;
  const dimension = {
    getBlock: (position: Vector3) => blocks.get(key(position)),
    setBlock(position: Vector3, block: string | { typeId: string } | { id: string }) {
      const typeId = typeof block === "string" ? block : "typeId" in block ? block.typeId : "test:" + block.id;
      blocks.set(key(position), { position, typeId, states: {} });
      if (typeId === "test:part" && fail) throw Error("native failure");
    },
  };
  assert.throws(() => structure.place(dimension, origin, 90), /native failure/);
  assert.ok([...blocks.values()].every(b => b.typeId === "minecraft:air"));
  fail = false;
  assert.deepEqual(structure.place(dimension, origin, 90), { placed: true });
  assert.equal(structure.inspect(dimension, origin, 90), "complete");
  assert.equal(structure.place(dimension, origin, 90).placed, false);
  blocks.delete(key(parts[1].position));
  assert.equal(structure.inspect(dimension, origin, 90), "unloaded");
});

test("large data commits atomically, round trips Unicode, and detects missing chunks", () => {
  const values = new Map<string, string>();
  let fail = false;
  const game = createGameAccess((operation, args) => {
    const key = String(args.key);
    if (operation === "data.get") return values.get(key) ?? null;
    if (operation !== "data.set") throw Error(operation);
    if (args.value === null) { values.delete(key); return; }
    if (fail && key.endsWith(":1:1")) throw Error("write failed");
    assert.ok(String(args.value).length <= 8000);
    values.set(key, String(args.value));
  }, identity => ({ ...identity, state: undefined, triggerEvent() {} }));
  const data = game.data, key = "test.large";
  values.set(key, JSON.stringify({ text: "legacy" }));
  assert.deepEqual(data.get(key), { text: "legacy" });
  const first = { text: "雪🌨️\u0000".repeat(2500) };
  data.set(key, first);
  assert.deepEqual(data.get(key), first);
  fail = true;
  assert.throws(() => data.set(key, { text: "y".repeat(12000) }), /write failed/);
  assert.deepEqual(data.get(key), first);
  fail = false;
  data.set(key, { text: "z".repeat(12000) });
  assert.equal(data.get<{ text: string }>(key)!.text.length, 12000);
  values.delete("~rw:test.large:1:1");
  assert.throws(() => data.get(key), /Missing persistent data chunk/);
  data.set(key, { text: "small" });
  assert.equal(values.get(key), '{"text":"small"}');
  assert.equal(values.size, 1);
  data.delete(key);
  assert.equal(data.get(key), undefined);
  assert.equal(values.size, 0);
});

test("scope owns nested lifetimes and releases remaining resources after an error", () => {
  const parent = new Scope();
  const child = parent.child();
  const log: string[] = [];
  parent.own(() => log.push("parent"));
  child.own(() => log.push("child"));
  child.own(() => { throw Error("cleanup"); });
  assert.throws(() => parent.close(), AggregateError);
  assert.deepEqual(log, ["parent", "child"]);
  assert.equal(child.closed, true);
  parent.close();
  assert.deepEqual(log, ["parent", "child"]);
});

test("timeline players preserve simultaneous cues, pause, seek without replay, and restart", () => {
  const timeline = defineTimeline(20, [
    { tick: 10, value: "chord1" }, { tick: 0, value: "start" },
    { tick: 10, value: "chord2" }, { tick: 20, value: "end" },
  ]);
  const player = timeline.player();
  player.play();
  assert.deepEqual(player.advance(0).map(cue => cue.value), ["start"]);
  assert.deepEqual(player.advance(10).map(cue => cue.value), ["chord1", "chord2"]);
  player.pause();
  assert.deepEqual(player.advance(5), []);
  assert.equal(player.position, 10);
  player.seek(15);
  player.play();
  assert.deepEqual(player.advance(100).map(cue => cue.value), ["end"]);
  assert.ok(player.finished);
  player.play();
  assert.deepEqual(player.advance(0).map(cue => cue.value), ["start"]);
  player.stop();
  assert.equal(player.position, 0);
  assert.equal(player.playing, false);
});

test("world sound calls preserve pitch and volume through the shared native bridge", () => {
  const calls: unknown[] = [];
  const game = createGameAccess((operation, args) => {
    calls.push({ operation, args });
  }, identity => ({ ...identity, state: undefined, triggerEvent() {} }));
  const dimension = game.dimension("overworld");
  const sound = "minecraft:block.note_block.harp";
  const position = vec.of(1, 2, 3);
  dimension.playSound(sound, position, { volume: 0.5, pitch: 1.25 });
  assert.deepEqual(calls, [{ operation: "dimension.sound", args: {
    dimension: "overworld", sound, position, volume: 0.5, pitch: 1.25,
  } }]);
  assert.throws(() => dimension.playSound(sound, position, { pitch: -1 }), /sound volume or pitch/);
});

test("motion snapshots restore dimension, rotation and velocity through the entity bridge", () => {
  const calls: unknown[] = [];
  const entity = {
    position: vec.of(1, 2, 3), dimension: { id: "nether" } as never,
    rotation: { yaw: 30, pitch: 15 }, velocity: vec.of(0, 2, 0), isAlive: true,
    teleport(location: unknown) { calls.push(location); },
  };
  const snapshot = captureMotion(entity);
  entity.rotation = { yaw: 0, pitch: 0 };
  entity.velocity = vec.of(0, 0, 0);
  restoreMotion(entity, snapshot);
  assert.deepEqual(calls, [{ x: 1, y: 2, z: 3, dimension: "nether" }]);
  assert.deepEqual(entity.rotation, { yaw: 30, pitch: 15 });
  assert.deepEqual(entity.velocity, vec.of(0, 2, 0));
});
