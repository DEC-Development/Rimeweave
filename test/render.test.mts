import test from "node:test";
import assert from "node:assert/strict";
import { render, transparent, type Mesh } from "../sdk/render.mts";
import { vec } from "../sdk/game.mts";
import { portalTiles, type SpatialTile } from "../sdk/render/portal.mts";
import { tilesFor } from "../sdk/render/display.mts";
import { createGameAccess } from "../sdk/game-runtime.mts";
import { sampleModel } from "../sdk/entity-model.mts";

const origin = vec.of(0, 0, 0);
const forward = vec.of(0, 0, 1);
const screen = { center: vec.of(0, 0, 2), normal: vec.of(0, 0, -1), width: 4, height: 4 };
const camera = render.createCamera({ position: origin, forward, fov: 90, near: 1, far: 8 });

test("depth, clipping, clear and target lifetime", () => {
  const target = render.createTarget(32, 32);
  const near = render.box(vec.of(0, 0, 2), vec.of(1, 1, 1), 0xff0000);
  const far = render.box(vec.of(0, 0, 5), vec.of(6, 6, 1), 0x00ff00);
  for (const scene of [
    [near, far],
    [far, near],
  ]) {
    camera.render({ scene, target });
    assert.equal(target.depth[16 * 32 + 16], 1.5);
    assert.equal(target.pixel(16, 16), 0xdb0000);
    assert.equal(target.pixel(7, 16), 0x00db00);
  }
  const clipped: Mesh = {
    vertices: [vec.of(-1, -1, 0.2), vec.of(1, -1, 4), vec.of(0, 1, 10)],
    indices: [0, 1, 2],
  };
  camera.render({ scene: [clipped], target });
  const depths = target.depth.filter(Number.isFinite);
  assert.ok(depths.length > 0 && depths.every((d) => d >= 1 && d <= 8));
  camera.render({ scene: [], target });
  assert.ok(target.pixels.every((v) => v === transparent));
  assert.throws(() => target.pixel(-1, 0));
  target.dispose();
  assert.throws(() => target.clear(), /disposed/);
  assert.throws(() => render.createTarget(1.2, 2));
});

test("a second pass samples the first camera with preserved orientation and cutouts", () => {
  const texture = render.createTarget(2, 2);
  texture.pixels.set([1, 2, transparent, 4]);
  const plane = render.plane(screen, texture),
    target = render.createTarget(12, 12);
  camera.render({ target, scene: [plane], clear: 7 });
  assert.deepEqual(
    [target.pixel(1, 1), target.pixel(10, 1), target.pixel(1, 10), target.pixel(10, 10)],
    [1, 2, 7, 4],
  );
  assert.equal(target.depth[121], Infinity);
  assert.throws(() => camera.render({ target: texture, scene: [plane] }), /sample/);
});

test("portal tracks either eye position, rotates the exit and clips behind it", () => {
  const exit = { center: vec.of(3, 0, 0), normal: vec.of(1, 0, 0) };
  const scene = [
    render.box(vec.of(2, 0, 0), vec.of(0.5, 2, 2), 0xff0000),
    render.box(vec.of(5, 0, 0), vec.of(0.4, 0.4, 0.4), 0x00ff00),
  ];
  const target = render.createTarget(64, 64);
  function center(x: number) {
    const view = render.portalCamera(vec.of(x, 0, 0), screen, exit)!;
    view.render({ scene, target });
    const green = [...target.pixels].flatMap((v, i) => (v > 0 ? [i % 64] : []));
    assert.ok(green.length > 0 && target.pixels.every((v) => v === -1 || v < 65536));
    return green.reduce((a, b) => a + b) / green.length;
  }
  assert.ok(center(1) < center(0) && center(0) < center(-1));
  assert.equal(render.portalCamera(screen.center, screen, exit), undefined);
});

test("block batches only publish completed scans and skip internal faces", () => {
  let samples: (string | null)[] = ["stone", "stone"];
  const game = createGameAccess(
    (op, a) => {
      assert.equal(op, "dimension.capture");
      return samples.slice(Number(a.start), Number(a.start) + Number(a.count));
    },
    (identity) => ({ ...identity, state: undefined, triggerEvent() {} }),
  );
  const scene = render.capture(game.dimension("nether"), { origin, size: vec.of(2, 1, 1) });
  assert.equal(scene.refresh(1), false);
  assert.equal(scene.terrain.indices.length, 0);
  assert.equal(scene.refresh(1), true);
  assert.equal(scene.terrain.indices.length, 60);
  const first = scene.terrain;
  scene.refresh();
  assert.equal(scene.terrain, first);
  samples = [null, "stone"];
  scene.refresh();
  assert.equal(scene.terrain.indices.length, 36);
});

test("model mesh follows the same animated bone corners as ray picking", () => {
  const pivot = { pivot: [0, 0, 0] as const, rotation: [0, 0, 0] as const };
  const pose = sampleModel(
    {
      bones: [
        { ...pivot, name: "arm", cubes: [{ ...pivot, origin: [0, 0, 0], size: [4, 4, 4], inflate: 0 }] },
      ],
      states: {},
    },
    { position: vec.of(2, 4, 6), yaw: 45 },
    undefined,
    0,
  );
  const mesh = render.model(pose, (bone) => (bone === "arm" ? 0xff0000 : undefined));
  assert.deepEqual(mesh.vertices, pose.bone("arm")!.cubes[0].corners);
  assert.equal(mesh.indices.length, 36);
});

test("display tiles merge in two axes, skip holes and bound noisy frames", () => {
  const target = render.createTarget(4, 4);
  target.pixels.set([2, 2, 3, 3, 2, 2, 3, 3, 2, 2, -1, -1, 2, 2, -1, -1]);
  assert.deepEqual(tilesFor(target, screen, 2).tiles, [
    [-1, 0, 2, 4, 2],
    [1, 1, 2, 2, 3],
  ]);
  target.pixels.set(Array.from({ length: 16 }, (_, i) => i));
  const reduced = tilesFor(target, screen, 4);
  assert.equal(reduced.tiles.length, 4);
  assert.equal(
    reduced.tiles.reduce((n, t) => n + t[2] * t[3], 0),
    16,
  );
});

test("frame disposal is idempotent and stops callbacks", () => {
  const ticks: number[] = [];
  let invoke = () => {},
    cleared = 0;
  const cancel = render.onFrame(
    {
      runInterval(fn) {
        invoke = fn;
        return 4;
      },
      clearRun(id) {
        cleared += id;
      },
    },
    2,
    (f) => ticks.push(f.tick),
  );
  invoke();
  invoke();
  cancel();
  cancel();
  invoke();
  assert.deepEqual(ticks, [2, 4]);
  assert.equal(cleared, 4);
});

test("visible native block faces retain cropped UVs through compositing and occlusion", () => {
  const game = createGameAccess(
    () => ["minecraft:stone"],
    (identity) => ({ ...identity, state: undefined, triggerEvent() {} }),
  );
  const scene = render.capture(game.dimension("overworld"), {
    origin: vec.of(0, 0, 1),
    size: vec.of(1, 1, 1),
  });
  scene.refresh();
  const target = render.createTarget(32, 32);
  const cam = render.createCamera({ position: vec.of(0.5, 0.5, 0), forward, fov: 90 });
  cam.render({ target, scene: [scene.terrain] });
  const tiles = tilesFor(target, screen, 20).tiles;
  assert.equal(tiles.length, 1);
  assert.deepEqual(tiles[0].slice(5), ["minecraft:stone", 4, 0, 0, 1, 1]);
  const overlay = render.box(vec.of(0.5, 0.5, 0.5), vec.of(0.1, 0.1, 0.1), 0xdd99ff);
  cam.render({ target, scene: [overlay], clear: false });
  const composite = render.createTarget(32, 32);
  camera.render({ target: composite, scene: [render.plane(screen, target)] });
  const parts = tilesFor(composite, screen, 20).tiles;
  assert.ok(parts.some((t) => t.length === 5));
  assert.ok(parts.some((t) => t[5] === "minecraft:stone" && t[10]! < 1));
  composite.clear(0);
  assert.deepEqual(tilesFor(composite, screen, 20).tiles, [[0, 0, 4, 4, 0]]);
});

function panel(w: number, h: number): Mesh {
  const face = { block: "minecraft:oak_log", face: 4 };
  return {
    vertices: [
      { x: w / 2, y: h / 2, z: 2, u: 0, v: 0 },
      { x: w / 2, y: -h / 2, z: 2, u: 0, v: 1 },
      { x: -w / 2, y: -h / 2, z: 2, u: 1, v: 1 },
      { x: -w / 2, y: h / 2, z: 2, u: 1, v: 0 },
    ],
    indices: [0, 1, 2, 0, 2, 3],
    materials: [face, face],
  };
}

test("a native strip one sample wide or tall projects the full visible texture", () => {
  for (const [w, h] of [
    [1, 9],
    [9, 1],
    [1, 1],
  ]) {
    const target = render.createTarget(9, 9);
    camera.render({ target, scene: [panel((4 * w) / 9, (4 * h) / 9)] });
    const { tiles } = tilesFor(target, screen, 8);
    assert.equal(tiles.length, 1);
    assert.deepEqual(tiles[0].slice(7), [0, 0, 1, 1]);
    const second = render.createTarget(27, 27);
    camera.render({ target: second, scene: [render.plane(screen, target)] });
    assert.deepEqual(tilesFor(second, screen, 8).tiles[0].slice(7), [0, 0, 1, 1]);
  }
});

test("a partially clipped one-pixel strip samples its actual fraction, not a fixed texel", () => {
  const target = render.createTarget(8, 8);
  camera.render({ target, scene: [{ ...panel(2, 4), position: vec.of(2.5, 0, 0) }] });
  const { tiles } = tilesFor(target, screen, 8);
  assert.equal(tiles.length, 1);
  assert.deepEqual(tiles[0].slice(7), [0.75, 0, 1, 1]);
});

test("touching instances of the same face keep separate texture mappings", () => {
  const target = render.createTarget(24, 24),
    p = panel(2, 4);
  camera.render({
    target,
    scene: [
      { ...p, position: vec.of(-1, 0, 0) },
      { ...p, position: vec.of(1, 0, 0) },
    ],
  });
  const { tiles } = tilesFor(target, screen, 8);
  assert.equal(tiles.length, 2);
  for (const t of tiles) assert.deepEqual(t.slice(7), [0, 0, 1, 1]);
});

test("a receding floor samples a wider depth interval in the distance", () => {
  const target = render.createTarget(32, 32);
  const floor = panel(2, 2);
  floor.vertices = [
    { x: 1, y: -1, z: 4, u: 0, v: 0 },
    { x: 1, y: -1, z: 2, u: 0, v: 1 },
    { x: -1, y: -1, z: 2, u: 1, v: 1 },
    { x: -1, y: -1, z: 4, u: 1, v: 0 },
  ];
  camera.render({ target, scene: [floor] });
  const { tiles } = tilesFor(target, screen, 32);
  const bands = tiles.sort((a, b) => b[1] - a[1]);
  assert.ok(bands.length >= 4);
  const first = bands[0],
    last = bands.at(-1)!;
  assert.ok(first[10]! - first[8]! > last[10]! - last[8]!);
  assert.equal(first[8], 0);
  assert.equal(last[10], 1);
});

function corners(tile: SpatialTile) {
  const [x, y, w, h, , , , , , , , z, rx, ry, rz, ux, uy, uz] = tile;
  const right = vec.of(rx, ry, rz),
    up = vec.of(ux, uy, uz);
  assert.ok(Math.abs(vec.dot(right, up)) < 1e-5);
  return [-1, 1].flatMap((a) =>
    [-1, 1].map((b) =>
      vec.add(vec.of(x, y, z), vec.add(vec.scale(right, (a * w) / 2), vec.scale(up, (b * h) / 2))),
    ),
  );
}

test("the three visible faces of an oblique cube share edges and one corner in space", () => {
  const cam = render.portalCamera(origin, screen, { center: screen.center, normal: forward })!;
  const cube = render.box(vec.of(0, -1.2, 5), vec.of(1.6, 1.6, 1.6), 0x99aa55);
  cube.yaw = 32;
  const target = render.createTarget(128, 128);
  cam.render({ scene: [cube], target });
  const packet = portalTiles(target, screen, 32);
  assert.ok(packet);
  assert.equal(packet.tiles.length, 3);
  const uses = new Map<string, number>();
  for (const tile of packet.tiles) {
    if (tile.length !== 18) assert.fail("expected a spatial face");
    for (const { x, y, z } of corners(tile)) {
      const key = [x, y, z].map((n) => Math.round(n * 10000)).join(",");
      uses.set(key, 1 + (uses.get(key) ?? 0));
    }
  }
  assert.deepEqual([...uses.values()].sort(), [1, 1, 1, 2, 2, 2, 3]);
  assert.equal(portalTiles(target, screen, 2), undefined);
  target.clear();
  assert.equal(portalTiles(target, screen, 32), undefined);
});

test("clipped tilted faces stay within the aperture, composited frames use pixel output", () => {
  const cam = render.portalCamera(origin, screen, { center: screen.center, normal: forward })!;
  const cube = render.box(vec.of(-4.8, -1.2, 5), vec.of(1.6, 1.6, 1.6), 0x99aa55);
  cube.yaw = 32;
  const target = render.createTarget(128, 128);
  cam.render({ scene: [cube], target });
  const packet = portalTiles(target, screen, 12);
  assert.ok(packet && packet.tiles.length > 1 && packet.tiles.length <= 12);
  for (const tile of packet.tiles) {
    if (tile.length !== 18) assert.fail("expected a spatial patch");
    for (const { x, y, z } of corners(tile)) {
      assert.ok(z < 0 && z > -2);
      assert.ok(Math.max(Math.abs(x), Math.abs(y)) <= z + 2 + 1e-5);
    }
  }
  cam.render({ scene: [cube], target, clear: false });
  assert.equal(portalTiles(target, screen, 12), undefined);
});

test("crowded terrain keeps the silhouette and the depth of foreground models", () => {
  const game = createGameAccess(
    (op, args) => Array(args.count as number).fill("minecraft:stone"),
    (identity) => ({ ...identity, state: undefined, triggerEvent() {} }),
  );
  const region = render.capture(game.dimension("overworld"), {
    origin: vec.of(-6, -6, 8),
    size: vec.of(12, 12, 1),
  });
  region.refresh();
  const target = render.createTarget(96, 96);
  const cam = render.portalCamera(origin, screen, { center: screen.center, normal: forward })!;
  const foreground = render.box(vec.of(0, 0, 4), vec.of(1, 1, 1), 0xed7011);
  cam.render({ target, scene: [region.terrain, foreground], clear: 0x93d3ff });
  const result = portalTiles(target, screen, 60);
  assert.ok(result && result.tiles.length <= 60);
  assert.ok(result.tiles.some((t) => t.length === 18 && t[5] === null));
  const terrain = result.tiles.filter((t) => t.length === 18 && t[5] === "minecraft:stone");
  assert.ok(terrain.length > 0);
  const area = terrain.reduce((sum, t) => sum + t[2] * t[3], 0);
  assert.ok(area > 8, "background terrain must not be dropped");
});
