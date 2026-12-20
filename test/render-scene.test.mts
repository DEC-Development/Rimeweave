import test from "node:test";
import assert from "node:assert/strict";
import type { Player } from "../sdk/runtime.d.mts";
import { vec } from "../sdk/game.mts";
import { createGameAccess } from "../sdk/game-runtime.mts";
import { render, type Display } from "../sdk/render.mts";
import { bindRenderHost } from "../sdk/render/host.mts";

const forward = vec.of(0, 0, 1),
  origin = vec.of(0, 0, 0);
const display = { position: vec.of(0, 0, 3), direction: vec.of(0, 0, -1) };

function setup() {
  const tasks = new Map<number, () => void>();
  const online = new Map<string, Player>();
  const packets: { id: string; tiles: number[][] }[] = [];
  const scans: unknown[] = [];
  let serial = 0;
  const context = {
    getPlayer: (id: string) => online.get(id),
    clock: {
      runInterval(fn: () => void) {
        tasks.set(++serial, fn);
        return serial;
      },
      clearRun(id: number) {
        tasks.delete(id);
      },
    },
  };
  const game = createGameAccess(
    (op, args) => {
      if (op === "dimension.entities") return [];
      assert.equal(op, "dimension.capture");
      scans.push(args.dimension);
      return Array(args.count as number).fill("minecraft:stone");
    },
    (identity) => ({ ...identity, state: undefined, triggerEvent() {} }),
  );
  function player(id: string, x: number) {
    const player = {
      id,
      dimension: game.dimension("overworld"),
      eyePosition: vec.of(x, 0, 0),
      viewDirection: forward,
    } as Player;
    online.set(id, player);
    bindRenderHost(
      player,
      (op, args) => {
        assert.equal(op, "player.render");
        packets.push({ id, tiles: args.tiles as number[][] });
      },
      context,
    );
    return player;
  }
  function step() {
    packets.length = 0;
    for (const task of [...tasks.values()]) task();
  }
  return { a: player("a", -0.4), b: player("b", 0.4), tasks, packets, online, scans, game, step };
}

test("a shared scene animates once and renders per viewer, pausing on hide and exit", () => {
  const { a, b, tasks, packets, online, step } = setup();
  const scene = render.scene({ display, interval: 2 });
  const cube = scene.box({ material: "minecraft:stone", rotation: vec.of(-20, 30, 0) });
  const ticks: number[] = [];
  const off = scene.onFrame(({ delta, tick }) => {
    ticks.push(tick);
    cube.rotation.z += delta * 45;
  });
  scene.show(a);
  scene.show(a);
  scene.show(b);
  assert.equal(tasks.size, 1);
  step();
  assert.deepEqual(ticks, [2]);
  assert.equal(cube.rotation.z, 4.5);
  assert.deepEqual(
    packets.map((p) => p.id),
    ["a", "b"],
  );
  assert.notDeepEqual(packets[0].tiles, packets[1].tiles);
  for (const packet of packets)
    assert.ok(packet.tiles.length === 3 && packet.tiles.every((t) => t.length === 18));
  scene.hide(a);
  step();
  assert.deepEqual(
    packets.map((p) => p.id),
    ["b"],
  );
  scene.hide(b);
  assert.equal(tasks.size, 0);
  scene.show(a);
  step();
  assert.deepEqual(ticks, [2, 4, 6]);
  off();
  cube.visible = false;
  step();
  assert.equal(packets[0].tiles.length, 0);
  assert.equal(ticks.length, 3);
  online.delete(a.id);
  step();
  assert.equal(tasks.size, 0);
  assert.equal(packets.length, 0);
  scene.dispose();
  scene.dispose();
  assert.throws(() => scene.show(b), /disposed/);
});

test("a portal shares one cross-dimension capture with independent eye projections", () => {
  const { game, a, b, packets, step, scans, tasks } = setup();
  const portal = render.portal({
    entrance: display,
    exit: { position: vec.of(0, 0, 100), direction: forward, dimension: game.dimension("nether") },
    region: { origin: vec.of(0, 0, 102), size: vec.of(1, 1, 1) },
  });
  portal.show(a);
  portal.show(b);
  step();
  assert.deepEqual(scans, ["nether"]);
  assert.equal(packets.length, 2);
  assert.ok(packets.every((p) => p.tiles.some((t) => t.length === 18)));
  assert.notDeepEqual(packets[0].tiles, packets[1].tiles);
  portal.dispose();
  assert.equal(tasks.size, 0);
});

test("a fixed camera renders once, accepts low-level meshes, and detaches world sources", () => {
  const { a, b, game, scans, step, packets } = setup();
  const camera = render.createCamera({ position: origin, forward });
  const draw = camera.render.bind(camera);
  let renders = 0;
  camera.render = (pass) => {
    renders++;
    return draw(pass);
  };
  const scene = render.scene({ camera, display });
  const mesh = render.box(vec.of(0, 0, 3), vec.of(1, 1, 1), 0xff33ff);
  const instance = scene.add(mesh);
  const detach = scene.capture(game.dimension("end"), {
    origin: vec.of(0, 0, 8),
    size: vec.of(2, 1, 1),
    blocksPerFrame: 1,
    entities: false,
  });
  scene.show(a);
  scene.show(b);
  step();
  assert.equal(renders, 1);
  assert.ok(packets[0].tiles.length);
  assert.deepEqual(packets[0].tiles, packets[1].tiles);
  scene.remove(instance);
  detach();
  step();
  assert.deepEqual(scans, ["end"]);
  assert.equal(packets[0].tiles.length, 0);
  scene.dispose();
});

test("custom cameras can skip a viewer and disposal from a frame cancels output", () => {
  const { a, b, step, packets, tasks } = setup();
  const scene = render.scene({
    display,
    camera: (viewer, screen: Display) =>
      viewer === a
        ? render.portalCamera(viewer.eyePosition, screen, { center: origin, normal: forward })
        : undefined,
  });
  scene.box({ position: vec.of(0, 0, 2) });
  scene.show(a);
  scene.show(b);
  step();
  assert.deepEqual(
    packets.map((p) => p.id),
    ["a"],
  );
  scene.onFrame(() => scene.dispose());
  step();
  assert.equal(tasks.size, 0);
  assert.equal(packets.length, 0);
});

test("portal crossings use the camera basis, respect edges and carry motion through a 90 degree turn", () => {
  const { game } = setup();
  const portal = render.portal({
    entrance: display,
    exit: { dimension: game.dimension("nether"), position: vec.of(8, 5, 1), direction: vec.of(1, 0, 0) },
  });
  const at = (x: number, z: number, y = 0.25) => vec.of(x, y, z);
  const hit = portal.crossing(at(0.25, 2), at(0.75, 4))!;
  assert.deepEqual(hit.position, vec.of(9, 5.25, 0.25));
  assert.equal(hit.horizontal, -0.5);
  assert.equal(hit.vertical, 0.25);
  assert.deepEqual(hit.transform(vec.of(0.2, 0.4, 1)), vec.of(1, 0.4, -0.2));
  assert.equal(portal.crossing(at(0, 4), at(0, 2)), undefined);
  assert.equal(portal.crossing(at(0, 3), at(0, 4)), undefined);
  assert.equal(portal.crossing(at(2, 2), at(2, 4)), undefined);
  assert.equal(portal.crossing(at(0, 2, 2), at(0, 4, 2)), undefined);
  portal.dispose();
});
