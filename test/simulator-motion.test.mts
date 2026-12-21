import assert from "node:assert/strict";
import test from "node:test";
import { PerspectiveCamera, Vector3 } from "three";
import {
  Simulation,
  SimulationClock,
  VoxelWorld,
  movement,
} from "@dec-development/rimeweave/simulator";
import { createLook } from "../lib/wiki/look.mts";

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
function runway() {
  const world = new VoxelWorld();
  for (let z = 0; z <= 12; z++) world.setBlock(0, -1, z, "stone");
  return new Simulation({
    world,
    spawn: { x: 0.5, y: 0, z: 0.5 },
    definitions: [{ id: "fox", goals: ["wander"] }],
  });
}

test("camera, stride and actors sample continuously between ticks at uneven frame intervals", () => {
  const sim = runway(),
    clock = new SimulationClock(sim);
  const a = sim.spawn("fox", { x: 0.5, y: 0, z: 4 });
  const save = sim.snapshot();
  const camera = new PerspectiveCamera(),
    look = createLook(camera, () => true);
  look.reset(sim.player);
  let t = 0;
  for (const dt of [0.05, 0.008, 0.013, 0.021, 0.02, 0.033, 0.064, 0.006]) {
    clock.advance(dt, { z: 1 });
    t += dt;
    const at = clock.player;
    look.update(at, sim.world, clock.distance, dt);
    close(at.z, 0.5 + (t - 0.05) * 4.3);
    close(clock.distance, at.z - 0.5);
    close(clock.actor(a).age, t * 20 - 1);
    close(camera.position.z - at.z, -5.35 * Math.cos(0.065) + 1.18 * Math.sin(0.065));
  }
  sim.restore(save);
  clock.reset();
  close(clock.player.z, 0.5);
  close(clock.distance, 0);
  assert.throws(() => clock.advance(NaN));
});

test("mouse input rotates immediately, V preserves aim and W follows the camera even when paused", () => {
  const sim = runway(),
    camera = new PerspectiveCamera(),
    look = createLook(camera, () => true);
  look.reset(sim.player);
  look.turn(Math.PI / 2 / 0.0026, -80);
  look.update(sim.player, sim.world, 0, 0);
  const thirdPosition = camera.position.clone();
  const aim = camera.getWorldDirection(new Vector3());
  look.first = true;
  look.update(sim.player, sim.world, 0, 0);
  close(camera.position.y, 1.62);
  const direction = camera.getWorldDirection(new Vector3());
  assert.ok(direction.x < -0.95 && direction.y > 0);
  const target = camera.position.clone().addScaledVector(direction, 4.3);
  close(target.sub(thirdPosition).normalize().distanceTo(aim), 0);
  look.keys.add("w");
  close(look.input().x, -1);
  close(look.input().z, 0);
  close(movement(0, 0, 1).x, -1);
  look.turn(0, 20000);
  look.update(sim.player, sim.world, 0, 0);
  assert.ok(camera.getWorldDirection(new Vector3()).y < -0.99);
  assert.equal(sim.tick, 0);
});

test("third person retracts before a wall and releases when clear", () => {
  const sim = runway(),
    camera = new PerspectiveCamera(),
    look = createLook(camera, () => true);
  look.reset(sim.player);
  sim.world.setBlock(0, 1, -1, "wall");
  assert.equal(look.update(sim.player, sim.world, 0, 0).showBody, false);
  assert.ok(camera.position.z > 0);
  sim.world.setBlock(0, 1, -1, "minecraft:air");
  assert.ok(look.update(sim.player, sim.world, 0, 0).showBody);
  assert.ok(camera.position.z < -4);
});

test("sprinting, diagonal movement, edge sneaking, jump and block placement respect the player bounds", () => {
  const sim = runway();
  sim.step(10, { z: 1, sprint: true });
  close(sim.player.z, 3.3);
  sim.step(50, { x: 1, sneak: true });
  assert.ok(sim.player.x > 1 && sim.player.x < 1.28);
  close(sim.player.y, 0);
  assert.equal(sim.block({ x: 0, y: 0, z: 3 }, "stone"), false);
  const clock = new SimulationClock(sim);
  clock.advance(0.075, { jump: true });
  close(clock.player.y, 0.21);
  const diagonal = runway();
  diagonal.step(1, { x: 1, z: 1 });
  close(Math.hypot(diagonal.player.x - 0.5, diagonal.player.z - 0.5), 0.215);
});
