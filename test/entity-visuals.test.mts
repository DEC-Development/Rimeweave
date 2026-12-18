import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import { loadParticleDefinitions } from "../lib/compiler/particles/registry.mts";
import { loadJavaParticles } from "../lib/compiler/particles/assets.mts";
import { javaEntityModel } from "../lib/platforms/java/entity-model.mts";
import { loadVisuals } from "../lib/compiler/entities/visuals.mts";
import { visualCondition } from "../lib/compiler/entities/visual-condition.mts";
import { nativeStateId } from "../sdk/entity-runtime.mts";

test("typed animation controller uses native behavior state, shared geometry and effects", async () => {
  const root = resolve("examples/entity-visuals"),
    c = config(root, "fabric");
  const declarations = await discoverDeclarations(c),
    [entity] = await loadEntities(c, declarations.entities);
  const particles = loadJavaParticles(c, await loadParticleDefinitions(c, declarations.particles));
  const visual = loadVisuals(c, entity);
  assert.deepEqual(visual.locators.get("staff_tip"), {
    bone: "arm",
    offset: [0, -9, -1],
    rotation: [0, 0, 0],
  });
  assert.deepEqual(visual.locators.get("core_center")?.offset, [0, 0, -1]);
  assert.deepEqual(
    visual.controllers.map((controller) => controller.name),
    ["visual", "behavior"],
  );
  const predicate = entity.client!.controller!.states.idle.transitions![0].when;
  assert.match(
    visualCondition(predicate, entity, c.id, "bedrock"),
    new RegExp(String(nativeStateId("casting"))),
  );
  assert.match(
    visualCondition(predicate, entity, c.id, "java"),
    /Objects.equals\(behaviorState,"casting"\)/,
  );
  assert.throws(
    () => visualCondition((self) => self.elapsed > 1, entity, c.id, "java", false),
    /state time/,
  );
  const model = javaEntityModel(c, entity, 0, particles)!;
  assert.match(model.source, /WeakHashMap<T,Clock\[\]>/);
  assert.match(model.source, /behaviorAge.applyAsLong\(entity\)/);
  assert.match(model.source, /renderOriginInverse.transformPosition\(locator/);
  assert.match(model.source, /LightTexture.FULL_BRIGHT/);
  assert.match(model.source, /MESH_6_0/);
  assert.match(model.source, /new Cue\("winter_visuals:frost_pulse",null,"staff_tip"\)/);
});

test("Bedrock addon contains generated controller transitions, timeline cues and render passes", async () => {
  const [artifact] = await build(resolve("examples/entity-visuals"), "bedrock", false);
  const files = unzipSync(readFileSync(artifact)),
    prefix = "winter_visuals_RP/";
  const json = (name: string) => JSON.parse(strFromU8(files[prefix + name]));
  const controller = json("animation_controllers/rw_sentinel.json").animation_controllers;
  const behavior = controller["controller.animation.winter_visuals.sentinel.rw_behavior"];
  assert.equal(behavior.initial_state, "entry");
  assert.equal(behavior.states.behavior_casting.blend_transition, 0.3);
  assert.match(behavior.states.entry.transitions[1].behavior_casting, /query.property/);
  const cue = json("animations/rw_sentinel_cues.json").animations[
    "animation.winter_visuals.sentinel.rw_behavior_behavior_casting_cues"
  ];
  assert.equal(cue.particle_effects["0.5"][0].locator, "staff_tip");
  const geometry = json("models/entity/rw_sentinel.geo.json")["minecraft:geometry"][0];
  assert.deepEqual(
    geometry.bones.find((bone: { name: string }) => bone.name === "arm").locators.staff_tip.offset,
    [6, 9, -1],
  );
  const client = json("entity/sentinel.entity.json")["minecraft:client_entity"].description;
  assert.equal(client.geometry.default, "geometry.winter_visuals.sentinel.rw");
  assert.equal(client.particle_effects.rw_effect_0, "winter_visuals:frost_pulse");
  const renders = json("render_controllers/rw_sentinel.json").render_controllers;
  const layer = renders["controller.render.winter_visuals.sentinel.rw_layer_1"];
  assert.equal(layer.ignore_lighting, true);
  assert.deepEqual(
    layer.part_visibility.find((part: object) => Object.hasOwn(part, "head")),
    { head: "0.0" },
  );
  assert.ok(
    json("materials/rw_sentinel.material").materials[
      "winter_visuals_sentinel_rw_layer_1:entity_alphablend"
    ],
  );
});
