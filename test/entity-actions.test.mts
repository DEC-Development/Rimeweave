import { createGameAccess } from "../sdk/game-runtime.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { loadParticleDefinitions } from "../lib/compiler/particles/registry.mts";
import { actionControl } from "../sdk/entity-action-runtime.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { defineEntity } from "../sdk/entity.mts";
import {
  nativeStateId,
  createEntityBindings,
  bindEntityDefinitions,
} from "../sdk/entity-runtime.mts";
import { nativeAnimationCues } from "../sdk/entity-timeline.mts";
import { config } from "../lib/project/config.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import { javaEntitySource } from "../lib/platforms/java/entities/entity-source.mts";
import { bedrockEntities } from "../lib/platforms/bedrock/entities/entities.mts";
import type { Entity } from "../sdk/runtime.d.mts";
import type { TickScope } from "../sdk/script.mts";
import type { Files } from "../lib/build/artifacts.mts";
import { guardHint, updateGuide, hintInterval } from "../examples/entity-visuals/src/guide.mts";
import { visibleThreats } from "../examples/entity-visuals/src/frost.mts";
import { frostGuardian, sentinel } from "../examples/entity-visuals/src/guards.mts";

const base = { id: "guardian", health: 20, size: { width: 1, height: 2 } };
const project = config(resolve("examples/entity-visuals"), "bedrock");

test("native actions without a model share one timeline and return to idle", async () => {
  const entity = defineEntity({
    ...base,
    actions: {
      windup: { duration: 5, next: "strike" },
      strike: {
        duration: 6,
        timeline: [
          {
            tick: 3,
            run(e) {
              e.data.set("hit", true);
            },
          },
        ],
      },
    },
    on: { interact: "windup" },
  });
  await loadEntities(project, [entity]);
  await assert.rejects(loadEntities({ ...project, mode: "rules" }, [entity]), /require runtime/);
  assert.equal(entity.stateMachine!.states.strike.animation, undefined);
  const files: Files = {};
  bedrockEntities(project, [entity], files, "bedrock");
  const bp = JSON.parse(String(files["winter_visuals_BP/entities/guardian.json"]))[
    "minecraft:entity"
  ];
  const finish =
    bp.component_groups["winter_visuals:rw_state_windup"]["minecraft:timer"].time_down_event.event;
  const route = bp.events[finish].sequence[0];
  assert.equal(route.filters.any_of[0].value, nativeStateId("windup"));
  assert.equal(route.sequence[0].set_property["winter_visuals:state"], nativeStateId("strike"));
  const cancel = bp.events["winter_visuals:rw_set_state_idle"].sequence[0];
  assert.ok(cancel.remove.component_groups.includes("winter_visuals:rw_timeline_strike_3"));
  const java = javaEntitySource(entity, "Guardian", project.id);
  assert.match(java, /if\(tick==3\).*rw_cue_strike_0/);
  assert.match(
    java,
    /case "winter_visuals:finish_windup"[^}]+contains\(rimeweaveState\(\)\)\)return;[^}]+rimeweaveSetState\("strike"\)/,
  );
});

test("a sentinel checks line of sight again when the cast lands and spares bystanders", () => {
  const hits: string[] = [];
  function mob(typeId: string, x: number) {
    return {
      typeId,
      isAlive: true,
      eyePosition: { x, y: 1, z: 0 },
      damage(amount: number, options: { source: Entity; cause: string }) {
        assert.equal(options.source, guard);
        hits.push(`${typeId}:${options.cause}:${amount}`);
        return true;
      },
      addEffect(id: string, { duration }: { duration: number }) {
        hits.push(`${id}:${duration}`);
      },
      emit({ id }: { id: string }) {
        hits.push(id);
      },
    };
  }

  const nearby = [mob("minecraft:player", 1), mob("minecraft:zombie", 3), mob("minecraft:spider", -4)];
  let wall = false;
  let state = "idle";
  let scan!: () => void;
  const guard = {
    isAlive: true,
    emit({ id }: { id: string }) { assert.equal(id, "winter_visuals:frost_wave"); },
    eyePosition: { x: 0, y: 1, z: 0 },
    actions: {
      isRunning: (name: string) => name === state,
      start(name: string) { state = name; },
    },
    lookAt(eye: unknown) { assert.equal(eye, nearby[1].eyePosition); },
    nearbyEntities(radius: number, { predicate }: { predicate: (mob: unknown) => boolean }) {
      assert.equal(radius, 6);
      return nearby.filter(predicate);
    },
    dimension: {
      raycastBlock(_origin: unknown, direction: { x: number }) {
        if (wall && direction.x > 0) return { distance: 2 };
      },
    },
  } as unknown as Entity;
  sentinel.controller!(guard, {
    own: dispose => dispose,
    interval(callback, ticks) {
      assert.equal(ticks, 10);
      scan = callback;
      return () => {};
    },
  }).onAttach!();

  scan();
  assert.equal(state, "casting");
  wall = true;
  scan();
  const cast = sentinel.stateMachine!.states.casting;
  const impact = cast.timeline!.find(cue => cue.tick === 14)!;
  impact.run!(guard, { state, tick: 14 });
  assert.deepEqual(hits, ["minecraft:spider:magic:4", "minecraft:slowness:60", "winter_visuals:frost_pulse"]);
});

test("a training guard responds to manual frost without taking damage or attracting patrols", () => {
  const log: string[] = [];
  const dummy = {
    typeId: "winter_visuals:training_guard",
    isAlive: true,
    eyePosition: { x: 4, y: 1, z: 0 },
    emit({ id }: { id: string }) { log.push(id); },
    actions: { start(name: string) { log.push(name); } },
    damage() { assert.fail("training targets must not take frost damage"); },
  };
  let blocked = false;
  const guard = {
    id: "practice",
    typeId: "winter_visuals:sentinel",
    eyePosition: { x: 0, y: 1, z: 0 },
    dimension: { raycastBlock: () => blocked ? { distance: 2 } : undefined },
    emit({ id }: { id: string }) { log.push(id); },
    nearbyEntities(radius: number, { predicate }: { predicate: (entity: unknown) => boolean }) {
      assert.equal(radius, 6);
      return [dummy].filter(predicate);
    },
  } as unknown as Entity;
  const impact = sentinel.stateMachine!.states.casting.timeline!.find(cue => cue.tick === 14)!;
  assert.deepEqual(visibleThreats(guard), []);
  assert.match(guardHint(guard)!, /空手/);
  impact.run!(guard, { state: "casting", tick: 14 });
  assert.deepEqual(log, ["winter_visuals:frost_wave", "winter_visuals:frost_pulse", "swing"]);
  assert.match(guardHint(guard)!, /命中 1 个练习靶/);
  blocked = true;
  log.length = 0;
  impact.run!(guard, { state: "casting", tick: 14 });
  assert.deepEqual(log, ["winter_visuals:frost_wave"]);
  assert.match(guardHint(guard)!, /未命中/);
  for (let tick = 0; tick < 40; tick += hintInterval) updateGuide([]);
  assert.match(guardHint(guard)!, /空手/);
});

test("guardian resistance starts when the shield is up and expires with the ward", async () => {
  const ward = frostGuardian.parallelActions!.ward;
  let elapsed = 0;
  const actor = {
    async waitTicks(ticks: number) { elapsed += ticks; },
    addEffect(id: string, options: { duration: number; amplifier: number }) {
      assert.equal(id, "minecraft:resistance");
      assert.equal(elapsed, 4);
      assert.equal(options.amplifier, 1);
      elapsed += options.duration;
    },
  };
  await ward.state.run!(actor as Entity & TickScope);
  assert.equal(elapsed, ward.duration);
});

test("boss decisions interrupt windup, enrage once per instance and chain two casts", async () => {
  const entities = await loadEntities(project);
  const compiled = entities.find((e) => e.id === "frost_guardian")!;
  const machine = compiled.stateMachine!;
  const next = (name: string) => compiled.events![machine.states[name].after!.event].to;
  assert.deepEqual(["enrage", "burst", "casting", "recover"].map(next), [
    "burst",
    "casting",
    "recover",
    "idle",
  ]);
  assert.deepEqual(Object.keys(machine.states), Object.keys(frostGuardian.stateMachine!.states));
  for (const action of ["burst", "casting"]) {
    assert.deepEqual(
      nativeAnimationCues(machine.states[action]).map((c) => c.tick),
      [10, 14],
    );
    assert.deepEqual(
      machine.states[action].animation!.cues!.map((c) => c.tick),
      [10, 18],
    );
  }
  function boss(id: string) {
    const data = new Map<string, unknown>();
    return {
      id,
      state: "idle",
      health: 180,
      data,
      typeId: "winter_visuals:frost_guardian",
      triggerEvent() {},
      run() {
        return true;
      },
      setState(name: string) {
        this.state = name;
      },
    };
  }
  const a = boss("a"),
    b = boss("b");
  let tick!: () => void;
  const pending: { entityId: string; eventId: string }[] = [];
  const bindings = createEntityBindings(
    {
      world: { getEntities: () => [a, b] as unknown as Entity[] },
      system: {
        runInterval(fn) {
          tick = fn;
          return 1;
        },
        clearRun() {},
      },
    },
    { watch: () => ({ drain: () => pending.splice(0), dispose() {} }) },
  );
  bindEntityDefinitions(project.id, [frostGuardian], bindings);
  function hurt() {
    pending.push({ entityId: a.id, eventId: "winter_visuals:hurt" });
    tick();
  }
  hurt();
  assert.equal(a.state, "windup");
  hurt();
  assert.equal(a.state, "stagger");
  a.health = 80;
  hurt();
  assert.equal(a.state, "enrage");
  a.state = "idle";
  hurt();
  assert.equal(a.state, "burst");
  assert.equal(b.state, "idle");
  assert.equal(b.data.has("enraged"), false);
  bindings.dispose();
});

test("invalid action names, timing and targets fail before packaging", () => {
  assert.throws(
    () =>
      defineEntity({
        ...base,
        actions: { cast: { duration: 3, timeline: [{ tick: 3, run() {} }] } },
      }),
    /outside action/,
  );
  assert.throws(
    () => defineEntity({ ...base, actions: { cast: { next: "idle" } } }),
    /requires duration/,
  );
  assert.throws(
    () => defineEntity({ ...base, actions: { cast: { duration: 3, next: "cast" } } }),
    /self-chain/,
  );
  assert.throws(
    // @ts-expect-error unknown next action
    () => defineEntity({ ...base, actions: { cast: { duration: 3, next: "typo" } } }),
    /Unknown action/,
  );
  assert.throws(
    // @ts-expect-error unknown hurt action
    () => defineEntity({ ...base, actions: { cast: {} }, on: { hurt: "typo" } }),
    /Unknown action/,
  );
});

test("independent action channels start, chain, animate and cancel across entity handles", async () => {
  const log: string[] = [];
  const definition = defineEntity({
    ...base,
    actions: {
      attack: { duration: 20 },
      shield: {
        channel: "defense",
        duration: 3,
        next: "cooldown",
        timeline: [
          {
            tick: 0,
            run(self) {
              log.push(self.id + ":shield-start");
            },
          },
          {
            tick: 2,
            run(self) {
              log.push(self.id + ":shield-pulse");
            },
          },
        ],
        onExit(self) {
          log.push(self.id + ":shield-exit");
        },
      },
      cooldown: { channel: "defense", duration: 2 },
      aura: { channel: "effect", duration: 10 },
    },
    on: {
      interact(self) {
        self.actions.start("shield");
        self.actions.start("aura");
        return "attack";
      },
    },
  });
  let tick!: () => void;
  const events: { entityId: string; eventId: string }[] = [];
  const actors = ["a", "b"].map((id) => ({
    id,
    typeId: "winter_visuals:guardian",
    state: "idle",
    setState(name: string) {
      this.state = name;
    },
    triggerEvent(event: string) {
      log.push(id + ":" + event);
    },
  }));
  const [a, b] = actors;
  let loaded = actors;
  const bindings = createEntityBindings(
    {
      world: { getEntities: () => loaded as unknown as Entity[] },
      system: {
        runInterval(fn) {
          tick = fn;
          return 1;
        },
        clearRun() {},
      },
    },
    { watch: () => ({ drain: () => events.splice(0), dispose() {} }) },
  );
  bindEntityDefinitions(project.id, [definition], bindings);
  tick();
  events.push({ entityId: a.id, eventId: "winter_visuals:interact" });
  tick();
  const actions = actionControl(a.id)!;
  assert.equal(a.state, "attack");
  assert.equal(actions.current("defense"), "shield");
  assert.equal(actions.current("effect"), "aura");
  assert.equal(actionControl(b.id)!.current("defense"), undefined);
  assert.equal(actions.start("cooldown"), false);
  tick();
  assert.ok(!log.includes("a:shield-pulse"));
  tick();
  assert.ok(log.includes("a:shield-pulse"));
  tick();
  assert.equal(actions.current("defense"), "cooldown");
  assert.equal(a.state, "attack");
  assert.equal(actions.start("shield", { interrupt: true }), true);
  assert.equal(log.filter((value) => value === "a:shield-start").length, 2);
  assert.equal(actions.stop("defense"), true);
  tick();
  tick();
  tick();
  assert.equal(log.filter((value) => value === "a:shield-pulse").length, 1);
  assert.equal(actions.current("effect"), "aura");
  loaded = [b];
  tick();
  assert.equal(actionControl(a.id), undefined);
  assert.equal(actions.start("shield"), false);
  assert.equal(b.state, "idle");
  bindings.dispose();
  const files: Files = {};
  const compiled = (await loadEntities(project)).find((value) => value.id === "frost_guardian")!;
  const declarations = await discoverDeclarations(project);
  const particles = await loadParticleDefinitions(project, declarations.particles);
  bedrockEntities(project, [compiled], files, "bedrock", particles);
  const native = JSON.parse(String(files["winter_visuals_BP/entities/frost_guardian.json"]))[
    "minecraft:entity"
  ];
  assert.equal(native.description.properties["winter_visuals:rw_action_defense"].client_sync, true);
  assert.equal(
    native.events["winter_visuals:rw_action_start_ward"].set_property[
      "winter_visuals:rw_action_defense"
    ],
    nativeStateId("ward"),
  );
  const visual = JSON.parse(
    String(files["winter_visuals_RP/animation_controllers/rw_frost_guardian.json"]),
  ).animation_controllers;
  assert.ok(visual["controller.animation.winter_visuals.frost_guardian.rw_action_defense"]);
  assert.match(JSON.stringify(visual), /query.property\('winter_visuals:rw_action_defense'\)/);
});

test("parallel actions cannot replace a different channel's clock or native movement", () => {
  assert.throws(
    () => defineEntity({ ...base, actions: { guard: { channel: "guard", movement: 0 } } }),
    /main action channel/,
  );
  assert.throws(
    () =>
      defineEntity({
        ...base,
        actions: { attack: {}, guard: { channel: "guard", duration: 2, next: "attack" } },
      }),
    /same channel/,
  );
});

test("native-only actions can be controlled without installing script polling", () => {
  const fixed = defineEntity({ ...base, actions: { cast: { duration: 3 } } });
  let state = "idle";
  const access = createGameAccess(
    () => {
      throw Error("unexpected game operation");
    },
    (identity) => ({
      ...identity,
      get state() {
        return state;
      },
      triggerEvent(event: string) {
        state = event.replace("rw_set_state_", "");
      },
    }),
  );
  const bindings = createEntityBindings(
    {
      world: {
        getEntities() {
          throw Error("unexpected query");
        },
      },
      system: {
        runInterval() {
          throw Error("unexpected polling");
        },
        clearRun() {},
      },
    },
    {
      watch() {
        throw Error("unexpected event subscription");
      },
    },
  );
  bindEntityDefinitions(project.id, [fixed], bindings);
  const entity = access.entity({ id: "native-fixed", typeId: project.id + ":" + base.id });
  assert.equal(entity.actions?.start("cast"), true);
  assert.equal(state, "cast");
  assert.equal(entity.actions?.stop(), true);
  assert.equal(state, "idle");
  const controls = entity.actions!;
  bindings.dispose();
  assert.equal(entity.actions, undefined);
  assert.equal(controls.start("cast"), false);
});
