import assert from "node:assert/strict";
import test from "node:test";
import { keyframes } from "../lib/compiler/entities/keyframes.mts";
import { javaAnimation } from "../lib/platforms/java/entities/entity-animation.mts";
import { config } from "../lib/project/config.mts";
import type { EntityPlan } from "../sdk/entity-plan.mts";

test("a spline controls both adjacent segments without crossing a cut or another linear key", () => {
  const smooth = { pre: [27.5, 0, 0], post: [27.5, 0, 0], lerp_mode: "catmullrom" };
  const track = keyframes({
    "0.0": [-25, 0, 0], "0.5": smooth, "1": [-25, 0, 0], "1.25": [0, 0, 0],
    "1.5": smooth, "2": { pre: [27.5, 0, 0], post: [0, 0, 0] },
  }, "walk", "rotation");
  assert.deepEqual(track.map(key => key.mode), [0, 1, 1, 0, 1, 0]);
  assert.deepEqual(track.at(-1)!.pre, [27.5, 0, 0]);
  assert.deepEqual(track.at(-1)!.post, [0, 0, 0]);
});

test("Java preserves local angles, declared loop length and boolean versus speed weights", () => {
  const entity: EntityPlan = {
    id: "bird", health: 1, size: { width: 1, height: 1 },
    client: {
      geometry: "geometry.bird", texture: "textures/bird",
      animate: [{ fly: "query.is_moving" }, { turn: "query.modified_move_speed" }],
    },
  };
  const { source } = javaAnimation(config("examples/entity-visuals"), entity, new Map([["wing", 0]]), {
    fly: { loop: true, animation_length: 1.41667, bones: { wing: {
      rotation: { "0.0": [0, 90, -45], "1.4167": [0, 0, 0] }, position: [1, 2, 3],
    } } },
    turn: { bones: { wing: { rotation: [0, "query.head_y_rotation(0) - this", 0] } } },
  }, [], [], new Map());
  assert.ok(source.includes(`0f,${Math.PI / 2}f,${-Math.PI / 4}f`));
  assert.ok(source.includes("1f,-2f,3f"));
  assert.ok(source.includes("elapsed%1.41667f"));
  assert.ok(source.includes("ageInTicks/20f,(moving?1f:0f)"));
  assert.ok(source.includes("ageInTicks/20f,speed"));
  assert.doesNotMatch(source, /Math\.toRadians\(-|getInitialPose\(\)\.yRot\)\*-1d/);
});
