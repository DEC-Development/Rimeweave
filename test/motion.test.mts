import { modelGeometries } from "../lib/compiler/models/geometry-format.mts";
import { lower } from "../lib/compiler/rules/commands.mts";
import { defineMod } from "../sdk/index.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { motion, surface, definePlayerAnimation } from "../sdk/entity.mts";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { loadVisuals } from "../lib/compiler/entities/visuals.mts";
import { legacyAnimationNumber } from "../lib/compiler/entities/legacy-animation.mts";
import { prepareVisualEntity } from "../lib/compiler/entities/legacy-client.mts";
import { javaPlayerMotionSources } from "../lib/platforms/java/entities/player-motion.mts";
import { javaEntityModel } from "../lib/platforms/java/entities/entity-model.mts";
import { javaRotation } from "../lib/platforms/java/entities/entity-animation.mts";
import { bedrockEntityVisuals } from "../lib/platforms/bedrock/entities/entity-visuals.mts";
import { loadJavaParticles } from "../lib/compiler/particles/assets.mts";
import { loadParticleDefinitions } from "../lib/compiler/particles/registry.mts";
import { bedrockPlayerAnimations } from "../lib/platforms/bedrock/entities/player-animation.mts";
import { visualNumber } from "../lib/compiler/entities/visual-condition.mts";
import type { Files } from "../lib/build/artifacts.mts";
import type { EntityPlan } from "../sdk/entity-plan.mts";

const root = resolve("examples/entity-visuals");
test("named TS controllers nest, blend and bind to native actions without playing child roots twice", async () => {
  const c=config(root), declarations=await discoverDeclarations(c), original=declarations.entities[0];
  const particles=await loadParticleDefinitions(c,declarations.particles);
  const entity: EntityPlan = {
    ...original,
    client:{
      ...original.client!,
      clips:{...original.client!.clips,cut:motion.clip(20,
        motion.rotate("head",motion.at(0,0,0,0),motion.cut(10,[0,0,0],[90,0,0]),motion.at(20,90,0,0)),
      )},
      controllers:{
        attack_sequence:motion.controller("windup",{
          windup:{play:["walk"],blendTicks:4,transitions:[{to:"cast",when:self=>self.anyFinished}]},
          cast:{play:["cast"],transitions:[{to:"windup",when:self=>self.finished}]},
        }),
        visual_loop:motion.controller("idle",{
          idle:{play:[{clip:"attack_sequence",weight:self=>Math.max(.25,self.speed,.5)}]},
        }),
      },
    },
  };
  const plan=loadVisuals(c,entity);
  const cut=plan.authored["animation.winter_visuals.sentinel.cut"].bones!.head.rotation as Record<string,unknown>;
  assert.deepEqual(cut["0.5"],{pre:[0,0,0],post:[90,0,0],lerp_mode:"linear"});
  assert.equal(plan.controllers.find(controller=>controller.name==="attack_sequence")?.nested,true);
  const files:Files={};
  const client=bedrockEntityVisuals(c,entity,files,"RP/",particles);
  const native=JSON.parse(String(files["RP/animation_controllers/rw_sentinel.json"])).animation_controllers;
  const alias=Object.entries(client.animations!).find(([,id])=>id.endsWith(".rw_attack_sequence"))?.[0];
  assert.ok(alias);
  assert.ok(!client.scripts!.animate!.includes(alias));
  assert.match(JSON.stringify(native),/query.any_animation_finished/);
  assert.match(JSON.stringify(native),/math.max/);
  const model=javaEntityModel(c,entity,0,loadJavaParticles(c,particles))!;
  assert.match(model.source,/GraphState/);
  assert.match(model.source,/state.children.computeIfAbsent/);
  assert.match(model.source,/boolean finished=\(state.flags&1\)!=0,anyFinished=/);
  assert.match(model.source,/entity.isNoAi\(\)\?Mth.rotLerp\(partial,entity.yRotO,entity.getYRot\(\)\):bodyYaw/);
  assert.deepEqual(javaRotation([90,90,90]),[Math.PI/2,-Math.PI/2,-Math.PI/2]);
  const cycle={...entity,client:{...entity.client!, controllers:{
    first:motion.controller("idle",{idle:{play:["second"]}}),
    second:motion.controller("idle",{idle:{play:["first"]}}),
  }}};
  assert.throws(()=>loadVisuals(c,cycle),/Recursive visual controller/);
  assert.match(visualNumber(self=>{
    const x=self.age*2;
    if(x>3) {const y=x**2;return Math.trunc(y);}
    return Math.sign(x);
  },entity,c.id,"bedrock"),/math.trunc\(math.pow/);
});

test("motion objects compose native transforms, curves, and material effects", async () => {
  const c = config(root),
    d = await discoverDeclarations(c),
    entity = d.entities[0];
  const plan = loadVisuals(c, entity),
    asset = plan.authored["animation.winter_visuals.sentinel.idle"];
  assert.ok(asset);
  assert.equal(asset.animation_length, 2);
  assert.equal(asset.loop, true);
  assert.equal(typeof (asset.bones!.head.rotation as unknown[])[0], "function");
  assert.equal(asset.motionCues?.[0].tick, 20);
  assert.match(
    visualNumber(
      (s) => {
        const phase = s.elapsed * Math.PI;
        return Math.sin(phase) * 30;
      },
      entity,
      c.id,
      "java",
    ),
    /Math.sin/,
  );
  assert.deepEqual(
    surface.material(surface.glow(), surface.offsetTexture(0.2, 0), surface.scaleTexture(2, 1)).uv,
    { offset: [0.2, 0], scale: [2, 1] },
  );
  assert.equal(motion.hold(motion.clip(1, motion.rotate("head", 0, 0, 0))).repeat, "hold");
});

test("legacy import resolves client aliases, named expressions and bone pivot queries", () => {
  const temp = mkdtempSync(resolve(tmpdir(), "rw-motion-"));
  try {
    const c = { ...config(root), root: temp };
    mkdirSync(resolve(temp, "assets/imports"), { recursive: true });
    writeFileSync(
      resolve(temp, "assets/imports/old.json"),
      JSON.stringify({
        "minecraft:client_entity": {
          description: {
            animations: { walk: "animation.old.walk" },
            scripts: {
              initialize: ["variable.speed_scale = 2;"],
              pre_animation: ["variable.angle=math.sin(query.life_time*180)*variable.speed_scale;"],
            },
            particle_effects: { pulse: "winter_visuals:frost_pulse" },
          },
        },
      }),
    );
    const entity: EntityPlan = {
      id: "mob",
      health: 10,
      size: { width: 1, height: 1 },
      client: {
        texture: "textures/test",
        geometry: "geometry.mob",
        importFrom: "imports/old.json",
      },
    };
    const prepared = prepareVisualEntity(c, entity);
    assert.equal(prepared.client!.animations!.walk, "animation.old.walk");
    const bones = new Map([["head", { name: "head", pivot: [0, 4, 0] as const }]]);
    assert.match(
      legacyAnimationNumber(
        "v.angle + q.get_default_bone_pivot('head',1) - this",
        prepared,
        c.id,
        "part0",
        "rotation",
        0,
        bones,
      ),
      /Math.sin\(Math.toRadians/,
    );
    assert.throws(
      () => legacyAnimationNumber("q.variant", prepared, c.id, "part0", "rotation", 0, bones),
      /declared client parameter/,
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("1.26.71 samples first-person gated splines without changing constant arm tracks or cuts", () => {
  const c = config(root);
  const move = definePlayerAnimation("turn", motion.clip(20,
    motion.rotate("root", motion.at(0, 0, 0, 0), motion.smooth(10, 40, 0, 0), motion.at(20, 0, 0, 0)),
    motion.move("waist", motion.smooth(0, 0, 0, 0), motion.cut(20, [2, 0, 0], [4, 0, 0])),
    motion.rotate("rightArm", motion.at(0, 0, 0, 0), motion.smooth(10, 40, 0, 0)),
    motion.rotate("leftArm", motion.at(0, 0, 0, 0), motion.smooth(10, self => self.lookPitch, 0, 0)),
  ));
  const bones = (resolvedMinecraft: string) => {
    const files: Files = {};
    bedrockPlayerAnimations({ ...c, resolvedMinecraft }, [move], files, "RP");
    const clips = JSON.parse(String(files["RP/animations/" + c.id + "_player_motions.json"])).animations;
    return clips["animation." + c.id + ".player.turn"].bones;
  };
  const current = bones("1.26.71");
  assert.doesNotMatch(JSON.stringify([current.root, current.waist]), /catmullrom/);
  assert.match(current.root.rotation["0.25"][0], /is_first_person.*22.5/);
  assert.match(current.root.rotation["0.5"][0], /is_first_person.*40/);
  assert.match(current.waist.position["1.0"].pre[0], /is_first_person.*2/);
  assert.match(current.waist.position["1.0"].post[0], /is_first_person.*4/);
  assert.equal(current.rightarm.rotation["0.5"].lerp_mode, "catmullrom");
  assert.doesNotMatch(JSON.stringify(current.leftarm), /catmullrom/);
  assert.match(current.leftarm.rotation["0.5"][0], /head_x_rotation/);
  assert.equal(bones("1.26.70").root.rotation["0.5"].lerp_mode, "catmullrom");
});

test("player animation compiles to native player bones and both Java render hooks", async () => {
  const c = config(root),
    d = await discoverDeclarations(c),
    animations = d.playerAnimations!;
  assert.equal(animations[0].id, "salute");
  const files: Files = {};
  const pause = definePlayerAnimation("pause", motion.clip(10));
  bedrockPlayerAnimations(c, [...animations, pause], files, "RP");
  const clips = JSON.parse(String(files[`RP/animations/${c.id}_player_motions.json`])).animations;
  assert.ok(clips["animation.winter_visuals.player.salute"].bones.rightarm);
  assert.deepEqual(clips["animation.winter_visuals.player.stop"], {
    animation_length: 0.05,
    loop: false,
  });
  assert.equal(clips["animation.winter_visuals.player.pause"].bones, undefined);
  for (const target of ["fabric", "neoforge"] as const) {
    const java = javaPlayerMotionSources(c, animations, target)!;
    assert.match(java.packet, /player_motion/);
    assert.match(java.modelMixin, /setupAnim/);
    assert.match(java.handMixin, /renderHand/);
    assert.doesNotMatch(java.handMixin, /@Redirect/);
    assert.match(java.handMixin, /arm\.xRot\s*\+=\s*PlayerMotionClient\.armPitch\(arm\)/);
    assert.match(java.handMixin, /sleeve\.xRot\s*\+=\s*PlayerMotionClient\.armPitch\(sleeve\)/);
    assert.match(java.client, /case "salute"/);
  }
});

test("legacy geometry and native rules use the same SDK motion definitions", () => {
  const geometries=modelGeometries({"geometry.old":{texturewidth:128,textureheight:64,bones:[{name:"head"}]}}) as {description:{identifier:string;texture_width:number}}[];
  assert.equal(geometries[0].description.identifier,"geometry.old");
  assert.equal(geometries[0].description.texture_width,128);
  const salute=definePlayerAnimation("salute",motion.clip(10,motion.rotate("rightArm",10,0,0)));
  const rules=defineMod(({firstSeen})=>firstSeen(player=>player.playAnimation(salute)));
  const files=lower("demo",rules,"bedrock").files;
  assert.match(files["first_seen.mcfunction"],/playanimation @s animation.demo.player.salute/);
});
