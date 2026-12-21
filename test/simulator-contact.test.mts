import assert from "node:assert/strict";
import { test } from "node:test";
import { Simulation, SimulationClock, VoxelWorld } from "../simulator/index.mts";

function corridor(rise = 0) {
  const world = new VoxelWorld();
  for (let x = -1; x <= 10; x++) world.setBlock(x, -1, 0, x < 2 ? "moss" : "step");
  return new Simulation({
    world,
    spawn: { x: 0.5, y: 0, z: 0.5 },
    solid: (id) =>
      id === "ceiling" ? true : { from: [0, 0, 0], to: [16, id === "step" ? 7 + rise : 7, 16] },
  });
}

test("landing on 7/16 terrain leaves the player free to walk without jumping", () => {
  const sim = corridor();
  sim.step(20);
  assert.equal(sim.player.y, -9 / 16);
  sim.step(20, { x: 1 });
  assert.ok(sim.player.x > 4.7);
  assert.equal(sim.player.y, -9 / 16);
});

test("automatic steps respect the height limit, walls and headroom", () => {
  const sim = corridor(9);
  sim.step(10);
  sim.step(15, { x: 1, stepHeight: 0.6 });
  assert.ok(sim.player.x > 3);
  assert.equal(sim.player.y, 0);
  for (const blockY of [0, 1]) {
    const blocked = corridor(9);
    blocked.world.setBlock(2, blockY, 0, "ceiling");
    blocked.step(10);
    blocked.step(15, { x: 1, stepHeight: 0.6 });
    assert.ok(blocked.player.x < 1.73);
    assert.equal(blocked.player.y, -9 / 16);
  }
});

test("display poses advance at render frequency with identical 20 Hz gameplay", () => {
  for (const fps of [60, 120, 144]) {
    const sim = corridor();
    sim.step(10);
    const clock = new SimulationClock(sim);
    const xs = new Set<number>();
    for (let i = 0; i < fps; i++) {
      clock.advance(1 / fps, { x: 1 });
      xs.add(clock.player.x);
    }
    assert.equal(sim.tick, 30);
    assert.ok(xs.size >= fps - Math.ceil(fps / 20));
    assert.ok(Math.abs(sim.player.x - 4.8) < 1e-6);
  }
});
