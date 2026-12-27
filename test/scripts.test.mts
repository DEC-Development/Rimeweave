import { bindActions } from "../sdk/entity-action-runtime.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { action, createGameAccess } from "../sdk/game-runtime.mts";
import { block, defineBlock } from "../sdk/block.mts";

test("state updates preserve other fields and reject invalid values and removed blocks", () => {
  const f = fixture();
  let setPower!: (value: number) => void;
  const lamp = block("lamp", {
    base: { texture: "textures/block/lamp" },
    state: { power: [0, 1, 2] },
    onInteract(self) {
      self.state.power++;
      setPower = value => { self.state.power = value; };
    },
  });
  const { events } = f.access.scripts.block(lamp);
  events.onInteract(f);
  events.onInteract(f);
  assert.deepEqual(f.current.states, { facing: "north", rw_view: "v0", power: 2 });
  assert.throws(() => setPower(3), /Invalid state/);
  f.remove();
  assert.throws(() => setPower(0), /Block removed/);
});
import { item, defineItem } from "../sdk/item.mts";
import { defineEntity } from "../sdk/entity.mts";
import { scriptHooks } from "../sdk/script.mts";

function fixture() {
  const values = new Map<string, string>();
  const timers = new Map<number, () => void>();
  const log: string[] = [];
  const player = { id: "alex", name: "Alex", typeId: "minecraft:player" };
  const position = { x: 2, y: 7, z: 20 };
  const current = { typeId: "test:lamp", states: { facing: "north", rw_view: "v0" } };
  let next = 0,
    token = "first",
    removed = false;
  const access = createGameAccess(
    (op, a) => {
      const key = String(a.token ?? a.typeId) + "/" + a.key;
      if (op === "itemData.valid") return a.token === token;
      if (op.startsWith("itemData.") && a.token !== token) throw Error("Item no longer held");
      switch (op) {
        case "blockData.type":
          return removed ? undefined : current.typeId;
        case "blockData.get":
        case "itemData.get":
          return values.get(key);
        case "blockData.set":
        case "itemData.set":
          values.set(key, String(a.value));
          return;
        case "dimension.block":
          return removed ? undefined : current;
        case "dimension.setBlock":
          current.states = a.states as typeof current.states;
          return;
        case "entity.find":
          return a.id === player.id ? player : null;
        case "entity.snapshot":
          return {
            alive: true,
            position,
            dimension: "overworld",
            viewDirection: { x: 1, y: 0, z: 0 },
          };
        case "entity.eye":
          return position;
        case "dimension.raycastBlock":
          return { position, block: current, distance: 4 };
        case "dimension.raycastEntities":
          assert.equal(a.distance, 4);
          return [{ position, entity: player, distance: 0 }];
        case "dimension.entities":
          return [player];
        case "dimension.sound":
          log.push(String(a.sound));
          return;
        default:
          throw Error(op);
      }
    },
    (identity) => ({ ...identity, state: undefined, triggerEvent() {} }),
  );
  access.scripts.install(
    {
      runInterval(fn, ticks) {
        assert.equal(ticks, 1);
        timers.set(++next, fn);
        return next;
      },
      clearRun(handle) {
        timers.delete(handle);
      },
    },
    () => {
      log.push("particle");
    },
    {
      getHeld: () => undefined,
      repairHeld: () => 0,
      damageHeld(_actor, amount, hand) {
        log.push(hand + "/" + amount);
        return amount;
      },
    },
  );
  const dimension = access.dimension("overworld");
  const block = {
    typeId: current.typeId,
    position,
    dimension,
    data: dimension.getBlockEntity(position)!.data,
  };
  return {
    access,
    log,
    player,
    block,
    current,
    timers,
    values,
    swap() {
      token = "second";
    },
    remove() {
      removed = true;
    },
    async tick() {
      for (const fn of [...timers.values()]) fn();
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

test("typed block fields refresh native views and preserve other properties", async () => {
  const f = fixture();
  const lamp = defineBlock({
    id: "lamp",
    texture: "textures/block/lamp",
    data: { lit: false },
    render(self) {
      return self.data.lit ? { light: 12 } : { light: 0 };
    },
    async onInteract(self, player) {
      self.data.lit = !self.data.lit;
      player.playSound("test:click");
      await self.waitTicks(2);
      self.data.lit = false;
    },
  });
  const { events } = f.access.scripts.block(lamp, [{ light: 12 }, { light: 0 }]);
  events.onPlace({ block: f.block });
  assert.equal(f.current.states.rw_view, "v1");
  events.onInteract(f);
  events.onInteract(f);
  assert.deepEqual(f.log, ["test:click"]);
  assert.deepEqual(f.current.states, { facing: "north", rw_view: "v0" });
  await f.tick();
  assert.equal(f.current.states.rw_view, "v0");
  await f.tick();
  assert.equal(f.current.states.rw_view, "v1");
  events.onInteract(f);
  f.remove();
  await f.tick();
  assert.equal(f.timers.size, 0);
  assert.equal(f.values.get("test:lamp/lit"), "true");
});

test("held item writes use the captured hand and stop on replacement by the same type", async () => {
  const f = fixture();
  const item = defineItem({
    id: "wand",
    texture: "textures/item/wand",
    data: { casts: 0 },
    durability: 50,
    async onUse(self, player) {
      const hit = player.raycast(10)!;
      assert.equal(hit.block?.typeId, "test:lamp");
      assert.equal(hit.nearbyEntities(2, { exclude: [player] }).length, 0);
      hit.emit("test:spark");
      self.data.casts++;
      self.damage(2);
      await self.waitTicks(1);
      self.damage(3);
    },
  });
  const { events } = f.access.scripts.item(item);
  events.onUse({
    player: f.player,
    hand: "offhand",
    token: "first",
    item: { typeId: "test:wand", count: 1 },
  });
  assert.equal(f.values.get("first/casts"), "1");
  f.swap();
  await f.tick();
  assert.deepEqual(f.log, ["particle", "offhand/2"]);
  assert.equal(f.timers.size, 0);
});

test("isAlive skips unloaded or replaced handles and propagates live snapshot errors", () => {
  const identity = { id: "a", typeId: "test:summon" };
  let current: typeof identity | null = null;
  let alive: boolean | undefined;
  const game = createGameAccess((op, args) => {
    assert.equal(args.id, identity.id);
    if (op === "entity.find") return current;
    if (op === "entity.snapshot" && alive !== undefined) return { alive };
    throw Error(op);
  }, info => ({ ...info, state: undefined, triggerEvent() {} }));
  const entity = game.entity(identity);
  assert.equal(entity.isAlive, false);
  current = { ...identity, typeId: "test:other" };
  assert.equal(entity.isAlive, false);
  current = identity;
  assert.throws(() => entity.isAlive, /entity\.snapshot/);
  alive = false;
  assert.equal(entity.isAlive, false);
  alive = true;
  assert.equal(entity.isAlive, true);
});

test("actions are shared across handles, cancellable and disposed with the runtime", async () => {
  const f = fixture();
  const a = f.access.entity(f.player),
    b = f.access.entity(f.player);
  const pulse = action(async (self) => {
    await self.waitTicks(1);
    self.playSound("test:pulse");
  });
  assert.equal(a.run(pulse), true);
  assert.equal(b.busy, true);
  assert.equal(b.run(pulse), false);
  b.cancelAction();
  await f.tick();
  assert.equal(a.busy, false);
  assert.equal(a.run(pulse), true);
  await f.tick();
  assert.deepEqual(f.log, ["test:pulse"]);
  b.run(pulse);
  f.access.scripts.dispose();
  await f.tick();
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.log, ["test:pulse"]);
});

test("removed authoring forms are rejected", () => {
  for (const kind of ["block", "item", "projectile"] as const)
    assert.throws(() => scriptHooks(kind, { events: {} }), /Unsupported/);
  assert.throws(() => scriptHooks("item", { use: { cooldownTicks: 20 } }), /cooldown/);
  assert.throws(() => scriptHooks("block", { stateMachine: {} }), /Unsupported/);
  assert.throws(
    () =>
      defineEntity({
        id: "old",
        health: 20,
        size: { width: 1, height: 1 },
        // @ts-expect-error entity authoring cannot supply a state machine
        stateMachine: {},
      }),
    /actions/,
  );
});

test("players and entity actions share interruptible script channels", async () => {
  const f = fixture();
  const player = f.access.entity(f.player);
  const pulse = action(async (self) => {
    await self.waitTicks(2);
    self.playSound("test:pulse");
  });
  assert.equal(player.run(pulse, { channel: "first" }), true);
  assert.equal(player.run(pulse, { channel: "second" }), true);
  assert.equal(player.isBusy("first"), true);
  player.cancelAction("first");
  await f.tick();
  await f.tick();
  assert.deepEqual(f.log, ["test:pulse"]);
  assert.equal(player.busy, false);

  const definition = defineEntity({
    id: "test",
    health: 10,
    size: { width: 1, height: 1 },
    actions: {
      focus: {
        channel: "ability",
        duration: 10,
        async run(self) {
          await self.waitTicks(2);
          self.playSound("test:focus");
        },
      },
    },
  });
  const binding = bindActions(player, definition, () => 0);
  binding.attach();
  const controls = binding.self.actions!;
  controls.start("focus");
  assert.equal(player.isBusy("ability"), true);
  controls.stop("ability");
  await f.tick();
  await f.tick();
  assert.deepEqual(f.log, ["test:pulse"]);
  controls.start("focus");
  await f.tick();
  await f.tick();
  assert.deepEqual(f.log, ["test:pulse", "test:focus"]);
  binding.dispose();
  assert.equal(controls.start("focus"), false);
});

test("item traits compose in order and computed fields read the current held stack", async () => {
  const f = fixture();
  const wand = item("wand", {
    base: {
      texture: "textures/items/wand",
      traits: [
        {
          onUse() {
            f.log.push("base");
          },
        },
      ],
    },
    data: { casts: 0 },
    state: { level: [0, 1, 2] },
    computed: { power: (self) => self.state.level * 10 + self.data.casts },
    traits: [
      {
        onUse(self) {
          self.state.level++;
        },
      },
      {
        async onUse(self) {
          await self.waitTicks(1);
          self.data.casts++;
        },
      },
    ],
    onUse(self) {
      const power: number = self.computed.power;
      f.log.push(self.definition.id + ":" + power);
    },
  });
  const { events } = f.access.scripts.item(wand);
  const use = () =>
    events.onUse({ player: f.player, token: "first", item: { typeId: "test:wand", count: 1 } });
  use();
  assert.deepEqual(f.log, ["base"]);
  await f.tick();
  use();
  await f.tick();
  assert.deepEqual(f.log, ["base", "wand:11", "base", "wand:22"]);
  assert.throws(use, /Invalid state/);
});

test("block traits and derived values use live native state", () => {
  const f = fixture();
  const lamp = block("lamp", {
    texture: "textures/block/lamp",
    state: { power: [0, 1] },
    computed: { lit: (self) => self.state.power > 0 },
    render(self) {
      return { light: self.computed.lit ? 8 : 0 };
    },
    traits: [
      {
        onInteract(self) {
          self.state.power = 1;
        },
      },
    ],
    onInteract(self) {
      const lit: boolean = self.computed.lit;
      assert.ok(lit);
      assert.equal(self.definition.id, "lamp");
    },
  });
  f.access.scripts.block(lamp).events.onInteract(f);
  assert.equal((f.current.states as Record<string, unknown>).power, 1);
});
