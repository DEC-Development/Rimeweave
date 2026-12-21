import assert from "node:assert/strict";
import test from "node:test";
import { motion } from "../sdk/motion.mts";
import { vec, type Vector3 } from "../sdk/game.mts";
import { sampleModel, type ModelRig } from "../sdk/entity-model.mts";
import { readFileSync } from "node:fs";

test("trail tracks the latest bend, pauses and handles vertical links", () => {
  const trail = motion.trail([1, 1, 1, 1]);
  const path = [vec.of(0,0,0), vec.of(0,0,1), vec.of(1,0,1), vec.of(1,0,0), vec.of(0,0,0)];
  for (const p of path) trail.record(p);
  assert.deepEqual(trail.advance(path[0]).points, path.reverse());
  const above = vec.of(0, 2, 0);
  const pose = trail.advance(above);
  assert.deepEqual(pose.points, [above, vec.of(0,1,0), ...path.slice(0,3)]);
  assert.deepEqual(trail.advance(above), pose);
  assert.ok(pose.rotations.flat().every(Number.isFinite));
  assert.throws(() => motion.trail([0]), RangeError);
});

test("bindings seed each actor independently and skip stationary poses", () => {
  const spine = motion.trailRig("head", "middle", "end");
  const writes: number[] = [];
  const actor = {visuals: {
    apply(patch: ReadonlyMap<unknown,number>) { writes.push(patch.size); },
    for() { throw Error("Unexpected viewer override"); },
  }};
  const body = spine.bind(actor, [1, 2, 1]);
  const start = vec.of(0,0,0);
  body.follow(start);
  body.follow(start);
  assert.deepEqual(writes, [6]);
  spine.bind(actor, 1, 0).follow(start);
  assert.deepEqual(writes, [6, 6]);
  assert.throws(() => spine.bind(actor, [1]), RangeError);
  assert.throws(() => spine.bind(actor, 1, -1), RangeError);
});

function dragonRig() {
  const file = new URL("../examples/lanternwake/assets/models/entity/star_dragon.geo.json", import.meta.url);
  const source = JSON.parse(readFileSync(file, "utf8"))["minecraft:geometry"][0].bones;
  const rig: ModelRig = {states:{}, bones:[]};
  for (const {name, pivot, parent} of source) {
    if (name !== "jaw") rig.bones.push({name, pivot, parent, cubes:[], rotation:[0,0,0]});
  }
  const tip = rig.bones.length;
  rig.bones.push({name:"tip", parent:"comet", pivot:[0,0,280], rotation:[0,0,0], cubes:[]});
  return {rig,tip};
}

test("dragon model pivots reconstruct the recorded 3D trail at varying speeds", () => {
  const {rig,tip} = dragonRig();
  const trail = motion.trail(Array(tip).fill(1.25));
  const history: Vector3[] = [];
  for (let i=0; i<480; i++) {
    const t = i/40 + 0.22*Math.sin(i/12);
    const position = vec.of(14*Math.sin(t), 4*Math.cos(t)+1.4*Math.sin(3*t), 7*Math.sin(2*t));
    history.unshift(position);
    const {points, yaw, rotations} = trail.advance(position);
    if (i < 160) continue;
    const model = sampleModel(rig, {position, yaw, rotations: new Map(
      rotations.map(([x,y],j) => [rig.bones[j].name, [x,y,0] as const]),
    )}, undefined, i);
    let k = 1;
    for (let j=1; j<=tip; j++) {
      const joint = model.bone(rig.bones[j].name)!.position;
      assert.ok(vec.distance(joint, points[j]) < 1e-8);
      assert.ok(Math.abs(vec.distance(joint,points[j-1])-1.25) < 1e-8);
      while (k < history.length && vec.distance(points[j-1],history[k]) < 1.25) k++;
      assert.ok(k < history.length);
      const a = history[k-1], b = history[k];
      assert.ok(vec.distance(a,joint)+vec.distance(joint,b)-vec.distance(a,b) < 1e-8);
    }
  }
});

test("one full flight keeps all replicated joints within half a model pixel", context => {
  const {rig,tip} = dragonRig();
  const bones = rig.bones.slice(0,tip).map(b => b.name);
  const spine = motion.trailRig(bones[0], bones[1], bones[2], ...bones.slice(3));
  const received = new Map<string,number>();
  let writes = 0, worst = 0, tail = 0;
  const body = spine.bind({visuals:{
    apply(patch) {
      writes += patch.size;
      for (const [property, value] of patch) received.set(property.key, Math.fround(value));
    },
    for() { throw Error("Unexpected viewer override"); },
  }}, 1.25);
  for (let i=-160; i<320; i++) {
    const t = 2 * Math.PI * i / 320;
    const position = vec.of(14*Math.sin(t), 4*Math.cos(t)+1.4*Math.sin(3*t), 7*Math.sin(2*t));
    if (i < 0) { body.record(position); continue; }
    const {points, yaw} = body.follow(position);
    const model = sampleModel(rig, {position, yaw, rotations: new Map(
      spine.channels.map(([x,y],j) => [bones[j], [received.get(x.key)!, received.get(y.key)!, 0] as const]),
    )}, undefined, i);
    for (let j=1; j<=tip; j++) {
      const error = vec.distance(model.bone(rig.bones[j].name)!.position, points[j]);
      worst = Math.max(worst, error);
      if (j === tip) tail = Math.max(tail, error);
    }
  }
  context.diagnostic(JSON.stringify({writes, baseline:320*tip*2, worst, tail}));
  assert.ok(worst <= 1/32 + 1e-5);
  assert.ok(writes < 320*tip);
});
