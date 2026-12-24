import { strict as assert } from "node:assert";
import test from "node:test";
import {
  Simulation,
  VoxelWorld,
  readWorldMap,
  type ActorDefinition,
} from "@dec-development/rimeweave/simulator";

function floor() {
  const w = new VoxelWorld();
  for (let x = -5; x <= 5; x++)
    for (let z = -5; z <= 5; z++) w.setBlock(x, -1, z, "minecraft:stone");
  return w;
}
const guard: ActorDefinition = {
  id: "guard",
  health: 10,
  movement: 0.3,
  power: 2,
  goals: ["meleeAttack"],
  triggers: { hurt: "alert" },
  states: { initial: "idle", states: { idle: {}, ready: { after: { ticks: 5, event: "calm" } } } },
  events: { alert: { from: ["idle"], to: "ready" }, calm: { to: "idle" } },
};

test("simulation steps, combat transitions and save/restore are deterministic without a renderer", () => {
  const sim = new Simulation({ world: floor(), definitions: [guard] });
  const events: string[] = [];
  const off = sim.subscribe((e) => events.push(e.type));
  const a = sim.spawn("guard", { x: 0, y: 0, z: 3 });
  assert.ok(sim.interact(a, "hurt", 4));
  assert.equal(a.state, "ready");
  assert.equal(a.health, 6);
  sim.step(4);
  assert.equal(a.state, "ready");
  const save = sim.snapshot();
  sim.step();
  assert.equal(a.state, "idle");
  sim.step(16);
  assert.equal(sim.player.health, 18);
  const final = sim.snapshot();
  sim.restore(JSON.parse(JSON.stringify(save)));
  sim.step(17);
  assert.deepEqual(sim.snapshot(), final);
  assert.ok(events.includes("attack"));
  off();
  const n = events.length;
  sim.reset();
  assert.equal(events.length, n);
  assert.equal(sim.tick, 0);
  assert.equal(sim.actors.length, 0);
});

test("a timed transition uses the new state's goals in the same tick", () => {
  const sim = new Simulation({
    world: floor(),
    definitions: [{
      ...guard,
      states: {
        initial: "ready",
        states: { ready: { after: { ticks: 1, event: "calm" } }, idle: { behaviors: [] } },
      },
    }],
  });
  const actor = sim.spawn("guard", { x: 1, y: 0, z: 0 });
  sim.step();
  assert.equal(actor.state, "idle");
  assert.equal(actor.age, 0);
  assert.equal(sim.player.health, 20);
  assert.equal(actor.cooldown, 0);
});

test("map import, fractional collision, movement, jump and reach", () => {
  const world = floor();
  world.setBlock(1, 0, 0, "demo:slab");
  const data = readWorldMap({
    version: 1,
    blocks: world.snapshot(),
    spawn: { x: 0.5, y: 0, z: 0.5 },
  });
  assert.throws(() => readWorldMap({ ...data, version: 2 }));
  const sim = new Simulation({
    world: new VoxelWorld(data.blocks),
    spawn: data.spawn,
    solid: (id) => (id === "demo:slab" ? { from: [0, 0, 0], to: [16, 8, 16] } : true),
  });
  sim.step(5, { x: 1 });
  assert.ok(sim.player.x < 0.75);
  sim.step(4, { x: 1, jump: true });
  sim.step(20);
  assert.equal(sim.player.y, 0.5);
  assert.equal(sim.block({ x: 8, y: 0, z: 0 }, "minecraft:stone"), false);
  assert.equal(sim.block({ x: 2, y: 0, z: 0 }, "minecraft:stone"), true);
  sim.reset();
  assert.equal(sim.world.getBlock(2, 0, 0), "minecraft:air");
  assert.throws(() => sim.step(-1));
});
test("rules share player tags and inventory across fixed intervals and use-on-block", () => {
  const sim = new Simulation({
    world: floor(),
    rules: {
      schema: 1,
      rules: [
        { event: "first", actions: [{ op: "tag", name: "visitor", enabled: true }] },
        {
          event: "interval",
          ticks: 3,
          actions: [
            {
              op: "if",
              name: "visitor",
              present: true,
              actions: [{ op: "give", item: "winter:key", count: 1 }],
            },
          ],
        },
        {
          event: "useOnBlock",
          item: "winter:key",
          actions: [{ op: "tag", name: "visitor", enabled: false }],
        },
      ],
    },
  });
  sim.step(6);
  sim.use("winter:key");
  sim.step(3);
  assert.equal(sim.player.inventory["winter:key"], 2);
  assert.deepEqual(sim.player.tags, []);
});
