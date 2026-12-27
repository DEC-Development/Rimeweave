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
import { javaEntityModel } from "../lib/platforms/java/entities/entity-model.mts";
import { loadVisuals } from "../lib/compiler/entities/visuals.mts";
import { visualCondition } from "../lib/compiler/entities/visual-condition.mts";
import { nativeStateId } from "../sdk/entity-runtime.mts";
import { bedrockEntities } from "../lib/platforms/bedrock/entities/entities.mts";
import { surface } from "../sdk/entity.mts";
import type { Files } from "../lib/build/artifacts.mts";

test("typed animation controller uses native behavior state, shared geometry and effects", async () => {
  const root = resolve("examples/entity-visuals"),
    c = config(root, "fabric");
  const declarations = await discoverDeclarations(c),
    [entity] = await loadEntities(c, declarations.entities);
  const particles = loadJavaParticles(c, await loadParticleDefinitions(c, declarations.particles));
  const wave = particles.find(particle => particle.id === "winter_visuals:frost_wave");
  assert.ok(wave);
  assert.match(wave.plan, /"disc"/);
  const visual = loadVisuals(c, entity);
  assert.deepEqual(visual.locators.get("staff_tip"), {
    bone: "crystal",
    offset: [0, 0, 0],
    rotation: [0, 0, 0],
  });
  assert.deepEqual(visual.locators.get("core_center")?.offset, [0, 0, -1]);
  assert.deepEqual(
    visual.controllers.map((controller) => controller.name),
    ["visual", "behavior"],
  );
  const busy = entity.client!.controller!.states.idle.transitions![0].when;
  assert.match(visualCondition(busy, entity, c.id, "bedrock"), new RegExp("!= " + nativeStateId("idle")));
  const predicate = entity.client!.render!.layers![0].when;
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
  assert.match(model.source, /WeakHashMap<T,GraphNode\[\]>/);
  assert.match(model.source, /behaviorAge.applyAsLong\(entity\)/);
  assert.match(model.source, /renderOriginInverse.transformPosition\(locator/);
  assert.match(model.source, /LightTexture.FULL_BRIGHT/);
  const core = [...visual.bones.keys()].indexOf("core");
  assert.ok(core >= 0);
  assert.ok(model.source.includes(`MESH_${core}_0`));
  assert.match(model.source, /Math\.acos/);
  assert.match(model.source, /new Cue\("winter_visuals:frost_pulse",null,"staff_tip"\)/);
  assert.match(model.source, /ParticleClient\.attach/);
  assert.match(model.source, /syncAttachments/);
  assert.match(model.source, /MaterialPass\.get/);
  assert.match(model.source, /UVConsumer/);
  assert.match(model.source, /Math\.sin/);
});

test("Bedrock addon contains generated controller transitions, timeline cues and render passes", async () => {
  const [artifact] = await build(resolve("examples/entity-visuals"), "bedrock", false);
  const files = unzipSync(readFileSync(artifact)),
    prefix = "winter_visuals_RP/";
  const json = (name: string) => JSON.parse(strFromU8(files[prefix + name]));
  const wave = json("particles/rimeweave/winter_visuals/frost_wave.particle.json");
  assert.equal(wave.format_version, "1.10.0");
  const components = wave.particle_effect.components;
  const disc = components["minecraft:emitter_shape_disc"];
  assert.equal(disc.surface_only, true);
  assert.equal(disc.direction, "outwards");
  const speed = components["minecraft:particle_initial_speed"];
  const duration = components["minecraft:particle_lifetime_expression"].max_lifetime;
  assert.equal(typeof speed, "number");
  assert.equal(disc.radius + speed * duration, 6);
  const colors = new Set<string>();
  for (const [entity, texture] of Object.entries({
    training_guard: "training", sentinel: "sentinel", frost_guardian: "guardian",
  })) {
    const description = json(`entity/${entity}.entity.json`)["minecraft:client_entity"].description;
    assert.equal(description.textures.default, "textures/entity/" + texture);
    const egg = description.spawn_egg;
    assert.match(egg.base_color, /^#[0-9A-F]{6}$/);
    assert.match(egg.overlay_color, /^#[0-9A-F]{6}$/);
    colors.add(egg.base_color);
    for (const locale of ["zh_CN", "en_US"]) {
      const names = strFromU8(files[prefix + "texts/" + locale + ".lang"]);
      assert.ok(names.includes("item.spawn_egg.entity.winter_visuals:" + entity + ".name="));
    }
    for (const path of Object.values(description.textures)) {
      const png = files[prefix + path + ".png"];
      assert.ok(png, String(path));
      const header = new DataView(png.buffer, png.byteOffset, png.byteLength);
      assert.deepEqual([header.getUint32(16), header.getUint32(20)], [128, 128]);
    }
  }
  assert.equal(colors.size, 3);
  const controller = json("animation_controllers/rw_sentinel.json").animation_controllers;
  const behavior = controller["controller.animation.winter_visuals.sentinel.rw_behavior"];
  assert.equal(behavior.initial_state, "entry");
  assert.equal(behavior.states.behavior_casting.blend_transition, 0.3);
  assert.match(behavior.states.entry.transitions[1].behavior_casting, /query.property/);
  const cue = json("animations/rw_sentinel_cues.json").animations[
    "animation.winter_visuals.sentinel.rw_behavior_behavior_casting_cues"
  ];
  assert.equal(cue.particle_effects["0.5"][0].locator, "staff_tip");
  assert.equal(cue.particle_effects["0.9"][0].locator, "staff_tip");
  assert.equal(cue.particle_effects["0.5"][0].bind_to_actor, false);
  assert.equal(cue.particle_effects["0.7"], undefined);
  const geometry = json("models/entity/rw_sentinel.geo.json")["minecraft:geometry"][0];
  assert.deepEqual(
    geometry.bones.find((bone: { name: string }) => bone.name === "crystal").locators.staff_tip.offset,
    [10, 23, -4],
  );
  const client = json("entity/sentinel.entity.json")["minecraft:client_entity"].description;
  assert.equal(client.geometry.default, "geometry.winter_visuals.sentinel.rw");
  assert.equal(client.particle_effects.rw_effect_0, "winter_visuals:frost_pulse");
  const attachments = behavior.states.behavior_casting.particle_effects;
  assert.deepEqual(attachments.map(({ locator }: { locator: string }) => locator), [
    "staff_tip",
    "core_center",
  ]);
  const guardian = json("animation_controllers/rw_frost_guardian.json").animation_controllers;
  const boss = guardian["controller.animation.winter_visuals.frost_guardian.rw_behavior"];
  for (const state of ["casting", "burst", "enrage"]) {
    const effects = boss.states["behavior_" + state].particle_effects;
    assert.equal(effects.length, state === "enrage" ? 1 : 2);
    for (const effect of effects) assert.deepEqual(Object.keys(effect).sort(), ["effect", "locator"]);
  }
  for (const effect of attachments) {
    assert.ok(!Object.hasOwn(effect, "bind_to_actor"));
    const id: string = client.particle_effects[effect.effect];
    const components = json(`particles/rimeweave/${id.replace(":", "/")}.particle.json`)
      .particle_effect.components;
    assert.deepEqual(components["minecraft:emitter_lifetime_looping"], {
      active_time: 0.8,
      sleep_time: 0,
    });
    assert.deepEqual(components["minecraft:emitter_local_space"], {
      position: effect.locator === "staff_tip",
      rotation: effect.locator === "staff_tip",
      velocity: false,
    });
    assert.match(
      components["minecraft:particle_appearance_tinting"].color[3],
      /variable\.particle_age/,
    );
  }
  const native = JSON.parse(strFromU8(files["winter_visuals_BP/entities/sentinel.json"]))[
    "minecraft:entity"
  ];
  const stage = (tick: number) => `winter_visuals:rw_timeline_casting_${tick}`;
  assert.equal(native.component_groups[stage(10)]["minecraft:timer"].time, 0.5);
  assert.equal(native.component_groups[stage(14)]["minecraft:timer"].time, 0.2);
  assert.equal(native.component_groups[stage(28)]["minecraft:timer"].time, 0.7);
  assert.equal(native.component_groups[stage(18)], undefined);
  assert.deepEqual(native.events[stage(10)].sequence[0].sequence[1].queue_command.command, [
    "scriptevent winter_visuals:rw_entity_event rw_cue_casting_0",
  ]);
  assert.deepEqual(native.events[stage(14)].sequence[0].sequence[1].queue_command.command, [
    "scriptevent winter_visuals:rw_entity_event rw_cue_casting_1",
  ]);
  const finish = native.events[stage(28)].sequence[0].sequence[1].trigger;
  assert.equal(native.events[finish].sequence[0].sequence[0].set_property["winter_visuals:state"], nativeStateId("idle"));
  assert.equal(native.events[finish].sequence[0].filters.any_of[0].value, nativeStateId("casting"));
  const renders = json("render_controllers/rw_sentinel.json").render_controllers;
  const layer = renders["controller.render.winter_visuals.sentinel.rw_layer_1"];
  assert.equal(layer.ignore_lighting, true);
  assert.deepEqual(
    layer.part_visibility.find((part: object) => Object.hasOwn(part, "head")),
    { head: "0.0" },
  );
  assert.deepEqual(client.materials, {default:"entity_alphatest", layer_1:"entity_beam_additive"});
  assert.equal(files[prefix + "materials/entity.material"], undefined);
  assert.match(layer.color.r, /math\.sin/);
  assert.match(layer.textures[0], /query\.hurt_time.*Texture\.layer_1_variant_0/);
});

test("Bedrock 26.32 emits versioned expressions for the frost wave and attached particles", async () => {
  const [artifact] = await build(resolve("examples/entity-visuals"), "bedrock", false, {
    minecraft: "1.26.32",
  });
  const files = unzipSync(readFileSync(artifact));
  const paths = Object.keys(files).filter(path => path.endsWith(".particle.json"));
  assert.ok(paths.some(path => path.endsWith("/frost_wave.particle.json")));
  assert.ok(paths.some(path => path.includes("/rw_attached_")));
  for (const path of paths) {
    const particle = JSON.parse(strFromU8(files[path]));
    assert.equal(particle.format_version, "1.26.10");
    const components = particle.particle_effect.components;
    const alpha = components["minecraft:particle_appearance_tinting"].color[3];
    assert.equal(alpha.version, 0);
    assert.match(alpha.expression, /variable\.particle_age/);
  }
});

test("advanced material passes share the Bedrock material table across guards", async () => {
  const c = config(resolve("examples/entity-visuals"), "bedrock");
  const declarations = await discoverDeclarations(c);
  const particles = await loadParticleDefinitions(c, declarations.particles);
  const guards = (await loadEntities(c, declarations.entities)).map(entity => {
    const client = entity.client;
    if (!client?.render?.layers) return entity;
    const layers = client.render.layers.map(layer => ({
      ...layer,
      material: surface.material(
        layer.material!,
        surface.depthTest("always"),
        surface.offsetTexture(self => (self.age * 0.08) % 1, 0),
      ),
    }));
    return { ...entity, client: { ...client, render: { ...client.render, layers } } };
  });
  const files: Files = {};
  bedrockEntities(c, guards, files, "bedrock", particles);
  const json = (name: string) => JSON.parse(String(files["winter_visuals_RP/" + name]));
  const layer = json("render_controllers/rw_sentinel.json").render_controllers[
    "controller.render.winter_visuals.sentinel.rw_layer_1"
  ];
  const material = json("materials/entity.material").materials[
    "winter_visuals_sentinel_rw_layer_1:entity_alphablend"
  ];
  const table = json("materials/entity.material").materials;
  assert.ok(table["winter_visuals_frost_guardian_rw_layer_1:entity_alphablend"]);
  assert.equal(material.blendDst, "One");
  assert.ok(material["+states"].includes("DisableDepthWrite"));
  assert.ok(material["+states"].includes("DisableDepthTest"));
  assert.ok(material["+defines"].includes("USE_UV_ANIM"));
  assert.match(layer.color.r, /math\.sin/);
  assert.match(layer.uv_anim.offset[0], /query\.life_time/);
});

test("NetEase data backend emits client-only attachments and dynamic render passes", async () => {
  const c = config(resolve("examples/entity-visuals"), "bedrock");
  const declarations = await discoverDeclarations(c);
  const [entity] = await loadEntities(c, declarations.entities);
  const particles = await loadParticleDefinitions(c, declarations.particles);
  const client = entity.client!;
  const files: Files = {};
  const pose = entity.stateMachine!.states.casting.animation!;
  bedrockEntities(
    c,
    [
      {
        ...entity,
        stateMachine: undefined,
        events: undefined,
        triggers: undefined,
        client: {
          ...client,
          controller: {
            initial: "idle",
            states: { idle: { play: ["idle"], attachments: pose.attachments } },
          },
          render: {
            ...client.render,
            layers: client.render!.layers!.map((layer) => ({
              ...layer,
              material: surface.material(layer.material!, surface.offsetTexture(0.2,0)),
              when: (self) => self.hurt,
            })),
          },
        },
      },
    ],
    files,
    "netease",
    particles,
  );
  const controller = JSON.parse(
    String(files["resource_pack/animation_controllers/rw_sentinel.json"]),
  ).animation_controllers;
  const visual = controller["controller.animation.winter_visuals.sentinel.rw_visual"];
  assert.equal(visual.states.idle.particle_effects.length, 2);
  for (const effect of visual.states.idle.particle_effects) {
    assert.ok(!Object.hasOwn(effect, "bind_to_actor"));
  }
  assert.ok(
    Object.keys(files).some(
      (key) => key.startsWith("resource_pack/particles/rimeweave/") && key.includes("rw_attached"),
    ),
  );
  const layer = JSON.parse(String(files["resource_pack/render_controllers/rw_sentinel.json"]))
    .render_controllers["controller.render.winter_visuals.sentinel.rw_layer_1"];
  assert.match(layer.color.r, /math\.sin/);
  assert.ok(layer.uv_anim);
});
