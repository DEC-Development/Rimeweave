import { readFileSync } from "node:fs";
import test from "node:test";
import { propertyLayout } from "../lib/platforms/bedrock/entities/property-layout.mts";
import { createPropertySync } from "../lib/platforms/bedrock/runtime/property-sync.mts";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { config } from "../lib/project/config.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import { compileModelRigs } from "../lib/compiler/entities/model-rig.mts";
import { motion } from "../sdk/entity.mts";
import { vec } from "../sdk/game.mts";
import { footContact } from "../sdk/footing.mts";
import { currentModel, sampleModel, type ModelRig } from "../sdk/entity-model.mts";
import { createGameAccess } from "../sdk/game-runtime.mts";
import { createEntityBindings, bindEntityDefinitions } from "../sdk/entity-runtime.mts";
import { strider } from "../examples/iron-strider/src/warden.mts";

test("3D chains reconstruct the target from local rotations and align the sole", () => {
  for (const lengths of [
    [5, 6],
    [4, 3, 4],
    [2, 3, 3, 4, 2],
  ]) {
    const target = vec.of(3, -6, 2),
      normal = vec.normalize(vec.of(1, 4, -1));
    const pose = motion.solveChain(lengths, { target, pole: vec.of(2, 0, -3), normal });
    assert.ok(pose.error < 0.0001);
    let y = 0;
    const rig: ModelRig = {
      bones: pose.points.map((_, i) => {
        if (i) y -= lengths[i - 1];
        return {
          name: String(i),
          parent: i ? String(i - 1) : undefined,
          pivot: [0, y, 0],
          rotation: pose.rotations[i],
          cubes: [
            {
              origin: [0, y, 0],
              size: [1, 1, 1],
              pivot: [0, y, 0],
              rotation: [0, 0, 0],
              inflate: 0,
            },
          ],
        };
      }),
      states: {},
    };
    const model = sampleModel(rig, { position: vec.of(0, 0, 0), yaw: 0 }, undefined, 0);
    const tip = model.bone(String(lengths.length))!;
    const local = (v: typeof target) => vec.of(16 * v.x, 16 * v.y, -16 * v.z);
    assert.ok(vec.distance(local(tip.position), target) < 0.0001);
    const corners = tip.cubes[0].corners;
    assert.ok(vec.distance(local(vec.subtract(corners[2], corners[0])), normal) < 0.0001);
  }
  assert.equal(motion.solveChain([1, 2, 3], { target: vec.of(0, 0, -9) }).error, 3);
  assert.equal(motion.solveChain([1, 8, 2], { target: vec.of(0, -1, 0) }).error, 4);
  assert.throws(() => motion.solveChain([0, 2], { target: vec.of(0, 0, 0) }));
});

test("sole probes distinguish ramps, ledges and empty space", () => {
  function probe(height: (z: number, x: number) => number | undefined) {
    return footContact(
      {
        raycastBlock(o) {
          const y = height(o.z, o.x);
          if (y === undefined) return;
          const position = vec.of(o.x, y, o.z);
          return {
            position,
            distance: o.y - y,
            block: { position, typeId: "minecraft:stone", states: {} },
          };
        },
      },
      vec.of(0, 0, 0),
      vec.of(0, 0, 1),
      1,
      1,
      1,
    );
  }
  assert.ok(probe((z, x) => x / 2)!.normal.x < -0.4);
  assert.ok(probe((z) => z / 2)!.normal.z < -0.4);
  assert.equal(probe((z) => (z > 0 ? 1 : 0))!.position.y, 1);
  assert.equal(
    probe(() => undefined),
    undefined,
  );
});

// Two outward faces fight for depth only when they share a plane and overlap in area.
function checkArmor(model: ReturnType<typeof sampleModel>) {
  const faces = [...model.parts].flatMap(([bone, part]) =>
    part.cubes.flatMap(({ corners }, index) =>
      [1, 2, 4].flatMap((bit) =>
        [0, bit].map((start) => {
          const origin = corners[start];
          const normal = vec.normalize(vec.subtract(origin, corners[start ^ bit]));
          const axes = [1, 2, 4].filter((i) => i !== bit);
          const vertices = [0, ...axes, axes[0] | axes[1]].map((i) => corners[start | i]);
          return {
            id: bone + "." + index,
            normal,
            vertices,
            edges: axes.map((i) => vec.normalize(vec.subtract(corners[start | i], origin))),
          };
        }),
      ),
    ),
  );
  for (const [i, a] of faces.entries())
    for (let j = i + 1; j < faces.length; j++) {
      const b = faces[j];
      if (vec.dot(a.normal, b.normal) < 1 - 1e-10) continue;
      if (Math.abs(vec.dot(a.normal, vec.subtract(a.vertices[0], b.vertices[0]))) > 1e-7) continue;
      const separate = [...a.edges, ...b.edges].some((axis) => {
        const x = a.vertices.map((p) => vec.dot(p, axis)),
          y = b.vertices.map((p) => vec.dot(p, axis));
        return (
          Math.min(Math.max(...x), Math.max(...y)) - Math.max(Math.min(...x), Math.min(...y)) < 1e-7
        );
      });
      assert.ok(separate, "Coplanar armor: " + a.id + " and " + b.id);
    }
}

test("strider armor layers have separate outer faces", () => {
  const geometry = JSON.parse(
    readFileSync(resolve("examples/iron-strider/assets/models/entity/warden.geo.json"), "utf8"),
  )["minecraft:geometry"][0];
  const rig: ModelRig = { bones: geometry.bones, states: {} };
  for (const bone of rig.bones) {
    bone.rotation ??= [0, 0, 0];
    for (const cube of bone.cubes) {
      cube.pivot ??= bone.pivot;
      cube.rotation ??= [0, 0, 0];
      cube.inflate ??= 0;
    }
  }
  for (const hidden of ["sword", "hammer"]) {
    const visible = {
      ...rig,
      bones: rig.bones.filter((b) => b.name !== hidden && b.name !== "edge"),
    };
    checkArmor(sampleModel(visible, { position: vec.of(0, 0, 0), yaw: 0 }, undefined, 0));
  }
});

const cfg = config(resolve("examples/iron-strider"), "bedrock");
const rigs = compileModelRigs(cfg, await loadEntities(cfg));
test("strider load hook drives the model and native properties with the same planted feet", () => {
  const triggered: string[] = [];
  let position = vec.of(0, 0, 0),
    yaw = 0,
    air = false;
  let state = "idle";
  const patch: Record<string, number> = {};
  let writes = 0, raw = 0;
  const native = {
    id: "iron", typeId: "iron_strider:warden",
    getProperty: () => undefined,
    setProperty() { writes++; },
  };
  const sync = createPropertySync(cfg.id, { [native.typeId]: propertyLayout(cfg.id, strider) });
  const game = createGameAccess(
    (op, args) => {
      if (op === "entity.find") return args.id === native.id ? native : null;
      if (op === "entity.snapshot") return { alive: true, position, dimension: "overworld" };
      if (op === "entity.pose") return { position, yaw, onGround: !air };
      if (op === "dimension.raycastBlock") {
        const o = args.origin as typeof position;
        return air ? null : { position: vec.of(o.x, 0, o.z) };
      }
      if (op === "entity.visual.apply") {
        const values = args.patch as Record<string, number>;
        raw += Object.keys(values).length;
        sync.apply(native, values);
        return Object.assign(patch, values);
      }
      throw Error(op);
    },
    (id) => ({
      ...id,
      get state() { return state; },
      triggerEvent(name) {
        triggered.push(name);
      },
    }),
  );
  const actor = game.entity({ id: "iron", typeId: "iron_strider:warden" });
  const timers = new Map<number, () => void>();
  let next = 0;
  const bindings = createEntityBindings(
    {
      world: { getEntities: () => [actor] },
      system: {
        runInterval(fn) {
          timers.set(++next, fn);
          return next;
        },
        clearRun(id) {
          timers.delete(id);
        },
      },
    },
    { watch: () => ({ dispose() {}, drain: () => [] }) },
  );
  let hit: import("../sdk/events.mts").EventListener<import("../sdk/events.mts").EntityDamageEvent>;
  const events = {
    entity: {
      hurt: {
        after: {
          supported: true,
          subscribe(fn: typeof hit) {
            hit = fn;
            return () => {};
          },
        },
      },
    },
  } as import("../sdk/events.mts").GameEventBus;
  bindEntityDefinitions(
    cfg.id,
    [
      {
        ...strider,
        onMeleeHit(self) {
          self.actions!.start("hammer");
        },
      },
    ],
    bindings,
    rigs.warden,
    events,
  );
  timers.get(1)!();
  const tick = timers.get(2)!;
  const feet = () => {
    tick();
    const model = currentModel(actor, () => ({ position, yaw }))!;
    checkArmor(model);
    if (state === "slash" || state === "reverse" || state === "cleave") {
      for (const hip of ["left_hip", "right_hip"]) {
        const top = Math.max(...model.bone(hip)!.cubes.flatMap(c => c.corners.map(p => p.y)));
        assert.ok(top < position.y + 45 / 16, state + " thigh enters belt at " + hip);
      }
    }
    return ["left_foot", "right_foot"].map((name) => model.bone(name)!.position);
  };
  let prev = feet();
  assert.equal(Object.keys(patch).length, 24);
  assert.ok(writes < raw);
  raw = writes = 0;
  const swings = [0, 0];
  for (let i = 1; i <= 90; i++) {
    position = vec.of(0, 0, i / 9);
    const now = feet();
    assert.ok(
      now.some((p, j) => Math.abs(p.y - 5 / 16) < 0.001 && vec.distance(p, prev[j]) < 0.001),
    );
    now.forEach((p, j) => {
      if (p.y > 0.8) swings[j]++;
    });
    prev = now;
  }
  assert.ok(writes <= raw && writes <= 862, "90 ticks walking: " + writes + "/" + raw);
  raw = writes = 0;
  assert.ok(swings.every((n) => n > 5));
  for (yaw = 10; yaw <= 180; yaw += 10) {
    const [a, b] = feet();
    const theta = (yaw * Math.PI) / 180;
    assert.ok((a.x - b.x) * Math.cos(theta) + (a.z - b.z) * Math.sin(theta) > 0.35);
  }
  assert.ok(writes < raw && writes <= 236, "180 degree turn: " + writes + "/" + raw);
  yaw = 90;
  for (let i = 0; i < 40; i++) prev = feet();
  assert.ok(
    prev.every(
      (p) => Math.abs(p.x) < 0.001 && Math.abs(Math.abs(p.z - position.z) - 0.625) < 0.001,
    ),
  );
  const model = currentModel(actor, () => ({ position, yaw }))!;
  const origin = vec.add(prev[0], vec.of(-3, -0.2, 0));
  assert.equal(
    model.raycast({ origin, direction: vec.of(1, 0, 0), distance: 4 })?.bone,
    "left_foot",
  );
  air = true;
  for (const height of [0.3, 0.6, 0.8, 0.9, 0.85, 0.6, 0.3]) {
    position = vec.of(0, height, 10);
    const airborne = feet();
    assert.ok(airborne.every((p) => p.y > height + 0.31));
  }
  position = vec.of(0, 0, 10);
  air = false;
  assert.ok(feet().every((p) => Math.abs(p.y - 5 / 16) < 0.001));
  assert.ok(patch.impact > 0);
  for (const [action, lead] of [["slash", 1], ["reverse", 0], ["cleave", 1]] as const) {
    state = action;
    let before = feet();
    for (let i = 0; i < 12; i++) {
      const after = feet();
      assert.ok(after.some((p,j) => vec.distance(p, before[j]) < 0.002 && Math.abs(p.y - 5/16) < 0.002));
      before = after;
    }
    // At 90 degrees forward is negative world X.
    assert.ok(before[lead].x < -0.6 && before[1-lead].x > 0.3, action + JSON.stringify(before));
  }
  state = "idle";
  const damage = {
    amount: 15,
    source: actor,
    entity: { id: "victim", typeId: "minecraft:zombie" },
    cause: "entityAttack",
  };
  hit!({ ...damage, cause: "projectile" });
  timers.get(1)!();
  assert.equal(triggered.length, 0);
  hit!(damage);
  timers.get(1)!();
  assert.ok(
    triggered.some((name) => name.includes("hammer")),
    JSON.stringify(triggered),
  );
  air = true;
  position = vec.of(50, 25, 50);
  assert.ok(feet().every((p) => p.y > 25));
});
