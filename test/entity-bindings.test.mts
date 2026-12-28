import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { createEntityBindings, bindEntityDefinitions } from "../sdk/entity-runtime.mts";
import type { Entity } from "../sdk/runtime.d.mts";
import { build } from "../lib/build/build.mts";

test("definitions bind native triggers and state hooks per instance and release unloaded controllers", () => {
  const calls: string[] = [],
    ticks = new Map<number, () => void>();
  let loaded: Entity[] = [],
    queued: { entityId: string; eventId: string }[] = [],
    disposed = 0;
  const runtime = createEntityBindings(
    {
      world: { getEntities: () => loaded },
      system: {
        runInterval(callback) {
          ticks.set(1, callback);
          return 1;
        },
        clearRun(id) {
          ticks.delete(id);
        },
      },
    },
    {
      watch() {
        return {
          drain() {
            const events = queued;
            queued = [];
            return events;
          },
          dispose() {
            disposed++;
          },
        };
      },
    },
  );
  const a = {
      id: "a",
      typeId: "demo:fox",
      state: "idle",
      triggerEvent() {},
    } as unknown as Entity & { state: string },
    b = { ...a, id: "b" };
  loaded = [a, b];
  bindEntityDefinitions(
    "demo",
    [
      {
        id: "fox",
        health: 10,
        size: { width: 1, height: 1 },
        stateMachine: {
          initial: "idle",
          states: {
            idle: {
              onEnter: (e) => calls.push("idle:" + e.id),
              onExit: (e) => calls.push("exit:" + e.id),
            },
            walk: { onEnter: (e) => calls.push("walk:" + e.id) },
          },
        },
        events: { hello: { run: (e) => calls.push("hello:" + e.id) } },
        controller(entity) {
          let count = 0;
          return {
            onTick() {
              calls.push("tick:" + entity.id + ":" + ++count);
            },
            onDetach() {
              calls.push("detach:" + entity.id);
            },
          };
        },
      },
    ],
    runtime,
  );
  const tick = () => ticks.get(1)!();
  tick();
  assert.deepEqual(calls, ["tick:a:1", "tick:b:1"]);
  calls.length = 0;
  a.state = "walk";
  queued.push({ entityId: "a", eventId: "demo:hello" });
  tick();
  assert.deepEqual(calls, ["exit:a", "walk:a", "tick:a:2", "tick:b:2", "hello:a"]);
  calls.length = 0;
  loaded = [b];
  tick();
  assert.deepEqual(calls, ["tick:b:3", "detach:a"]);
  calls.length = 0;
  loaded = [a, b];
  tick();
  assert.deepEqual(calls, ["tick:a:1", "tick:b:4"]);
  runtime.dispose();
  runtime.dispose();
  assert.equal(calls.filter((call) => call === "detach:b").length, 1);
  assert.equal(disposed, 1);
  assert.equal(ticks.size, 0);
});

test("a terminal state can remove its entity before the next tick and queued events", () => {
  let tick!: () => void;
  let loaded = true, state = "armed", detached = 0, detonations = 0;
  const actor = {
    id: "charge", typeId: "demo:charge",
    get state() {
      assert.ok(loaded, "read state after removal");
      return state;
    },
    remove() { loaded = false; },
  } as unknown as Entity;
  const bindings = createEntityBindings({
    world: { getEntities: () => loaded ? [actor] : [], getEntity: () => loaded ? actor : undefined },
    system: { runInterval(fn) { tick = fn; return 1; }, clearRun() {} },
  }, { watch: () => ({
    drain: () => loaded ? [] : [{ entityId: actor.id, eventId: "demo:finish_armed" }],
    dispose() {},
  }) });
  bindEntityDefinitions("demo", [{
    id: "charge", health: 1, size: { width: 1, height: 1 },
    stateMachine: { initial: "armed", states: {
      armed: {},
      explode: { onEnter(self) { detonations++; self.remove(); } },
    } },
    controller: () => ({
      onEvent() { assert.fail("delivered event after removal"); },
      onDetach() { detached++; },
    }),
  }], bindings);
  tick();
  state = "explode";
  tick();
  tick();
  bindings.dispose();
  assert.equal(detonations, 1);
  assert.equal(detached, 1);
});

test("an entity removed between discovery and its interval is never accessed again", () => {
  const entity = { id: "a", typeId: "demo:summon" } as Entity;
  let loaded = true, runs = 0, next = 0;
  const timers = new Map<number, () => void>();
  const bindings = createEntityBindings({
    world: {
      getEntities: () => loaded ? [entity] : [],
      getEntity: () => loaded ? entity : undefined,
    },
    system: {
      runInterval(fn) { timers.set(++next, fn); return next; },
      clearRun(id) { timers.delete(id); },
    },
  }, { watch: () => ({ drain: () => [], dispose() {} }) });
  bindEntityDefinitions("demo", [{
    id: "summon", health: 5, size: { width: 1, height: 1 },
    controller(_self, resources) {
      resources.interval(() => { runs++; }, 1);
      return {};
    },
  }], bindings);
  timers.get(1)!();
  timers.get(2)!();
  timers.get(1)!();
  loaded = false;
  timers.get(2)!();
  assert.equal(runs, 1);
  timers.get(1)!();
  assert.equal(timers.size, 1);
  bindings.dispose();
});

test("disposing bindings resets running visuals only for loaded, living entities", () => {
  const events: string[] = [], released: string[] = [];
  const actors = ["gone", "live", "dead", "idle"].map(id => ({
    id, typeId: "demo:summon", state: "idle",
    get isAlive() {
      if (id === "gone") throw Error("Entity no longer loaded: " + id);
      return id !== "dead";
    },
    triggerEvent(name: string) { events.push(id + ":" + name); },
  } as unknown as Entity));
  const loaded = new Map(actors.map(entity => [entity.id, entity]));
  let tick!: () => void;
  const bindings = createEntityBindings({
    world: {
      getEntities: () => [...loaded.values()],
      getEntity(id) {
        assert.notEqual(id, "idle");
        return loaded.get(id);
      },
    },
    system: { runInterval(fn) { tick = fn; return 1; }, clearRun() {} },
  }, { watch: () => ({ drain: () => [], dispose() {} }) });
  bindEntityDefinitions("demo", [{
    id: "summon", health: 5, size: { width: 1, height: 1 },
    stateMachine: { initial: "idle", states: { idle: {} } },
    parallelActions: { ward: { channel: "shield", state: {} } },
    controller(self, resources) {
      resources.own(() => released.push(self.id));
      return { onAttach() { if (self.id !== "idle") self.actions!.start("ward"); } };
    },
  }], bindings);
  tick();
  events.length = 0;
  loaded.delete("gone"); // Shutdown precedes the next discovery tick.
  bindings.dispose();
  assert.deepEqual(events, ["live:rw_action_stop_shield"]);
  assert.deepEqual(released, actors.map(entity => entity.id));
});

test("disposing a binding during attachment stops callbacks and still permits rebinding", () => {
  let callback = () => {},
    disposed = 0,
    ticks = 0,
    events = 0;
  const entity = {
    id: "a",
    typeId: "demo:fox",
    state: undefined,
    triggerEvent() {},
  } as unknown as Entity;
  const runtime = createEntityBindings(
    {
      world: { getEntities: () => [entity] },
      system: {
        runInterval(fn) {
          callback = fn;
          return 1;
        },
        clearRun() {},
      },
    },
    {
      watch() {
        return {
          drain() {
            events++;
            return [];
          },
          dispose() {
            disposed++;
          },
        };
      },
    },
  );
  const stop = runtime.bind("demo:fox", () => ({
    onAttach() {
      stop();
    },
    onTick() {
      ticks++;
    },
  }));
  callback();
  assert.equal(disposed, 1);
  assert.equal(ticks, 0);
  assert.equal(events, 0);
  const next = runtime.bind("demo:fox", () => ({}));
  assert.throws(() => runtime.bind("demo:fox", () => ({})), /already bound/);
  next();
});

test("animation timeline dispatches typed callbacks in native event order per entity", () => {
  const calls: string[] = [];
  const a = { id: "a", typeId: "demo:fox", state: "cast", triggerEvent() {} } as unknown as Entity;
  const b = { ...a, id: "b" };
  let tick = () => {};
  let queued = [
    { entityId: "a", eventId: "demo:rw_cue_cast_1" },
    { entityId: "b", eventId: "demo:rw_cue_cast_1" },
    { entityId: "a", eventId: "demo:rw_cue_cast_0" },
  ];
  const runtime = createEntityBindings(
    {
      world: { getEntities: () => [a, b] },
      system: {
        runInterval(fn) {
          tick = fn;
          return 1;
        },
        clearRun() {},
      },
    },
    {
      watch() {
        return {
          drain() {
            const events = queued;
            queued = [];
            return events;
          },
          dispose() {},
        };
      },
    },
  );
  bindEntityDefinitions(
    "demo",
    [
      {
        id: "fox",
        health: 10,
        size: { width: 1, height: 1 },
        stateMachine: {
          initial: "cast",
          states: {
            cast: {
              animation: {
                cues: [
                  {
                    tick: 14,
                    run(entity, cue) {
                      calls.push(`${entity.id}:${cue.state}:${cue.tick}`);
                    },
                  },
                  {
                    tick: 10,
                    effect: { particle: "demo:snow" },
                    run(entity, cue) {
                      calls.push(`${entity.id}:${cue.state}:${cue.tick}`);
                    },
                  },
                ],
              },
            },
          },
        },
        controller: () => ({
          onEvent(id) {
            calls.push(id);
          },
        }),
      },
    ],
    runtime,
  );
  tick();
  tick();
  assert.deepEqual(calls, ["a:cast:10", "b:cast:10", "a:cast:14"]);
  runtime.dispose();
});

test("a built Bedrock example automatically runs entity trigger code through native script events", async () => {
  const [artifact] = await build(resolve("examples/custom-entity"), "bedrock", false);
  const files = unzipSync(readFileSync(artifact));
  const definition = JSON.parse(strFromU8(files["custom_entity_BP/entities/listener.json"]))[
    "minecraft:entity"
  ];
  assert.equal(
    definition.events["custom_entity:interact"].sequence[0].queue_command.command,
    "scriptevent custom_entity:rw_entity_event interact",
  );
  assert.equal(
    definition.components["minecraft:interact"].interactions[0].on_interact.event,
    "custom_entity:interact",
  );
  const callbacks = new Map<number, () => void>(),
    listeners = new Set<(event: any) => void>(),
    messages: string[] = [];
  let next = 0;
  const entity = {
    id: "native-1",
    typeId: "custom_entity:listener",
    getProperty() {
      return undefined;
    },
    triggerEvent() {},
  };
  const mock = {
    world: {
      sendMessage: (text: string) => messages.push(text),
      getAllPlayers: () => [],
      getEntity: (id: string) => (id === entity.id ? entity : undefined),
      getDimension: (name: string) => ({
        getEntities: ({ type }: { type: string }) => (name === "overworld" && type === entity.typeId ? [entity] : []),
      }),
    },
    system: {
      runInterval(fn: () => void) {
        const id = ++next;
        callbacks.set(id, fn);
        return id;
      },
      clearRun(id: number) {
        callbacks.delete(id);
      },
      afterEvents: {
        scriptEventReceive: {
          subscribe(fn: (e: any) => void) {
            listeners.add(fn);
          },
          unsubscribe(fn: (e: any) => void) {
            listeners.delete(fn);
          },
        },
      },
    },
  };
  const key = "__rimeweaveEntityTest";
  (globalThis as Record<string, unknown>)[key] = mock;
  const native =
    "data:text/javascript;base64," +
    Buffer.from(
      `export const world=globalThis.${key}.world;export const system=globalThis.${key}.system;export class MolangVariableMap { setFloat() {} } export class ItemStack {} export class BlockPermutation {}`,
    ).toString("base64");
  const source = strFromU8(files["custom_entity_BP/scripts/main.js"]).replaceAll(
    'from "@minecraft/server"',
    `from "${native}"`,
  );
  try {
    await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
    assert.equal(listeners.size, 3); // listener, frostling and scout
    for (const callback of [...callbacks.values()]) callback();
    for (const listener of listeners)
      listener({ id: "custom_entity:rw_entity_event", message: "interact", sourceEntity: entity });
    for (const callback of [...callbacks.values()]) callback();
    assert.deepEqual(messages, ["native-1 收到了交互事件。"]);
  } finally {
    delete (globalThis as Record<string, unknown>)[key];
  }
});
