import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { motion, surface } from "../sdk/entity.mts";
import type { EntityPlan } from "../sdk/entity-plan.mts";
import { sampleModel } from "../sdk/entity-model.mts";
import { entityVisuals, registerVisuals } from "../sdk/visual-property.mts";
import type { Player } from "../sdk/runtime.d.mts";
import { vec } from "../sdk/game.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import { config } from "../lib/project/config.mts";
import { visualCondition, visualNumber } from "../lib/compiler/entities/visual-condition.mts";
import { compileModelRigs } from "../lib/compiler/entities/model-rig.mts";
import { solveLimb } from "../lib/compiler/entities/ik.mts";
import { loadVisuals } from "../lib/compiler/entities/visuals.mts";

const c = config(resolve("examples/entity-visuals"), "bedrock");

test("viewer patches retain identity, validate ranges and clear just one player's field", () => {
  const visible = surface.property("visible", false);
  const light = surface.property("light", 0.5);
  const entity = { id: "whale", typeId: "demo:whale" };
  registerVisuals(entity.typeId, [visible, light]);
  const values = new Map();
  const visuals = entityVisuals(entity, (op, args) => {
    assert.equal(args.id, "whale");
    if (op === "entity.visual.supported") return true;
    assert.equal(op, "entity.visual.set");
    const key = args.viewer + "/" + args.key;
    if (args.value === null) values.delete(key);
    else values.set(key, args.value);
  });
  const a = visuals.for({ id: "a" } as Player),
    b = visuals.for({ id: "b" } as Player);
  assert.ok(a.supported);
  a.set(visible, true);
  a.set(light, 0.8);
  b.set(light, 0.2);
  a.reset(light);
  assert.deepEqual(
    [...values],
    [
      ["a/visible", true],
      ["b/light", 0.2],
    ],
  );
  assert.throws(() => b.set(light, 1.5), RangeError);
  assert.throws(() => b.set(light, NaN), RangeError);
  assert.throws(() => {
    // @ts-expect-error boolean properties reject numeric writes in TS and at runtime
    b.set(visible, 1);
  }, TypeError);
  assert.equal(entityVisuals(entity, () => false).for({ id: "legacy" } as Player).supported, false);
  assert.throws(() => a.set(surface.property("light", 0), 1), /Undeclared/);
  assert.throws(() => surface.property("bad:key", false), /Invalid/);
  const plan: EntityPlan = {
    id: "whale",
    health: 1,
    size: { width: 1, height: 1 },
    client: { texture: "textures/test", geometry: "geometry.test", properties: [visible, light] },
  };
  assert.match(visualCondition(visible, plan, "demo", "java"), /rwVisual\("visible"\) != 0/);
  assert.equal(
    visualNumber(light, plan, "demo", "bedrock"),
    "query.property('demo:rw_view_light')",
  );
  assert.throws(
    () => visualNumber(surface.property("unused", 0), plan, "demo", "java"),
    /Undeclared/,
  );
});

test("procedural IK hits the authored ankle target every tick, including the loop seam", async () => {
  const guard = (await loadEntities(c)).find((e) => e.id === "sentinel")!;
  const walk = guard.client!.clips!.walk;
  const plan: EntityPlan = {
    id: "stride",
    health: 1,
    size: guard.size,
    client: {
      geometry: guard.client!.geometry,
      texture: guard.client!.texture,
      hitboxes: ["left_foot", "right_foot"],
      clips: { walk },
      locators: { toe: { bone: "left_foot", offset: [0, 0, -3] } },
    },
    stateMachine: { initial: "walk", states: { walk: { animation: { play: ["walk"] } } } },
  };
  const rig = compileModelRigs(c, [plan]).stride;
  for (let tick = 0; tick <= 32; tick++) {
    const pose = sampleModel(rig, { position: vec.of(0, 0, 0), yaw: 0 }, "walk", tick);
    const phase = (tick * Math.PI) / 8;
    for (const side of [-1, 1]) {
      const foot = pose.bone(side === 1 ? "left_foot" : "right_foot")!.position;
      const expected = vec.of(
        (side * 2.25) / 16,
        (2 * Math.max(0, side * Math.sin(phase))) / 16,
        (-side * 3 * Math.cos(phase)) / 16,
      );
      assert.ok(vec.distance(foot, expected) < 1e-6, JSON.stringify({ tick, foot, expected }));
    }
    const toe = vec.subtract(pose.locator("toe")!, pose.bone("left_foot")!.position);
    assert.ok(vec.distance(toe, vec.of(0, 0, 3 / 16)) < 1e-6);
  }
  const hidden = surface.property("private", 1);
  const invalid = motion.ik("left_leg", "left_shin", "left_foot", { forward: 0, down: hidden });
  assert.throws(
    () =>
      compileModelRigs(c, [
        {
          ...plan,
          client: {
            ...plan.client!,
            properties: [hidden],
            clips: { walk: motion.clip(10, invalid) },
          },
        },
      ]),
    /only support constants and elapsed/,
  );
});

test("a standalone IK clip emits real tracks without requiring a manual keyframe", async () => {
  const guard = (await loadEntities(c)).find((e) => e.id === "sentinel")!;
  const clip = motion.clip(
    10,
    motion.ik("right_leg", "right_shin", "right_foot", {
      forward: 2,
      down: 7,
      keepLevel: true,
    }),
  );
  const plan = {
    ...guard,
    client: { ...guard.client!, clips: { ...guard.client!.clips, reach: clip } },
  };
  const asset = loadVisuals(c, plan).authored["animation.winter_visuals.sentinel.reach"];
  assert.deepEqual(Object.keys(asset.bones ?? {}), ["right_leg", "right_shin", "right_foot"]);
});

test("IK clamps near and far targets, reverses bend, blends and validates the real hierarchy", async () => {
  const guard = (await loadEntities(c)).find((e) => e.id === "sentinel")!;
  const { bones } = loadVisuals(c, guard);
  const solve = (down: number, bend: "forward" | "backward" = "forward", weight = 1) =>
    solveLimb(
      motion.ik("left_leg", "left_shin", "left_foot", { down, forward: 0, bend, weight }),
      bones,
    ).map((track) => track.keys[0].value[0] as number);
  assert.ok(solve(100).every((value) => Math.abs(value) < 1e-6));
  assert.ok(solve(0).every(Number.isFinite));
  assert.equal(solve(0)[1], 180);
  assert.deepEqual(
    solve(6, "backward"),
    solve(6).map((n) => -n),
  );
  assert.deepEqual(
    solve(6, "forward", 0.5),
    solve(6).map((n) => n * 0.5),
  );
  assert.throws(() => solve(6, "forward", 2), /weight/);
  assert.throws(
    () =>
      solveLimb(motion.ik("left_leg", "right_shin", "right_foot", { forward: 0, down: 8 }), bones),
    /direct child/,
  );
});
