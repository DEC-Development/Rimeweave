import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { unzipSync, strFromU8 } from "fflate";
import { create } from "../lib/project/create.mts";
import { build } from "../lib/build/build.mts";
import { config as projectConfig } from "../lib/project/config.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import { applyNeoForgeEntities } from "../lib/platforms/neoforge/entities.mts";
import { bedrockEntities } from "../lib/platforms/bedrock/entities.mts";
import { validateEntityStateMachine } from "../lib/compiler/entities/validate.mts";
import { nativeStateId } from "../sdk/entity-runtime.mts";
import type { EntityPlan } from "../sdk/entity-plan.mts";

test("Bedrock explosive devices retain immediate fuse and collision properties", () => {
  const c = projectConfig(resolve("examples/dungeon"), "bedrock");
  const entity: EntityPlan = {
    id: "mine", health: 20, size: { width: 0.01, height: 0.01 }, spawnable: false,
    bedrockExplosiveDevice: { family: ["tnt", "inanimate"], collision: { width: 0, height: 0 },
      fuseSeconds: 0, power: 3, causesFire: true, pushable: false, pushableByPiston: true },
  };
  validateEntityStateMachine(entity);
  const files: Record<string, string | Uint8Array> = {};
  bedrockEntities(c, [entity], files, "bedrock");
  const result = JSON.parse(String(files[`${c.id}_BP/entities/mine.json`]))["minecraft:entity"];
  assert.deepEqual(result.components["minecraft:explode"], {
    fuse_length: 0, fuse_lit: true, power: 3, causes_fire: true,
  });
  assert.deepEqual(result.components["minecraft:collision_box"], { width: 0, height: 0 });
  assert.deepEqual(result.components["minecraft:pushable"], { is_pushable: false, is_pushable_by_piston: true });
  assert.equal(result.components["minecraft:health"], undefined);
  assert.throws(() => validateEntityStateMachine({ ...entity, bedrockExplosiveDevice: {
    ...entity.bedrockExplosiveDevice!, fuseSeconds: -1,
  } }), /Invalid Bedrock explosive device/);
});

test("entity definitions register behavior for Bedrock and Java renderer choices are explicit", async () => {
  const root = mkdtempSync(join(tmpdir(), "rimeweave-entity-"));
  try {
    const dir = join(root, "Arctic");
    create(dir);
    mkdirSync(join(dir, "node_modules", "@dec-development"), { recursive: true });
    symlinkSync(
      resolve("."),
      join(dir, "node_modules", "@dec-development", "rimeweave"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const config = JSON.parse(readFileSync(join(dir, "rimeweave.json"), "utf8"));
    config.entities = "src/entities.mts";
    config.targets = ["bedrock"];
    writeFileSync(join(dir, "rimeweave.json"), JSON.stringify(config));
    mkdirSync(join(dir, "native", "resource"), { recursive: true });
    writeFileSync(
      join(dir, "native", "resource", "manifest.json"),
      JSON.stringify({
        format_version: 2,
        header: { uuid: "f4f946c5-e4cc-4eb9-9206-2d1f1043dc34", version: [1, 0, 0] },
      }),
    );
    writeFileSync(
      join(dir, "src/entities.mts"),
      `import {defineEntities,defineEntity} from '@dec-development/rimeweave/entity';
export default defineEntities({id:'fox',health:12,size:{width:0.7,height:0.8},movement:0.25,client:{texture:'textures/entity/fox',geometry:'geometry.fox',animations:{walk:'animation.fox.walk',controller:'controller.animation.fox'}},behaviors:[{kind:'wander',priority:4,speedMultiplier:0.8},{kind:'lookAtPlayer',priority:5}]});`,
    );
    const [file] = await build(dir, "bedrock", false);
    const files = unzipSync(readFileSync(file));
    const entity = JSON.parse(strFromU8(files["arctic_BP/entities/fox.json"]))["minecraft:entity"];
    assert.equal(entity.description.identifier, "arctic:fox");
    const client = JSON.parse(strFromU8(files["arctic_RP/entity/fox.entity.json"]))[
      "minecraft:client_entity"
    ].description;
    assert.equal(client.identifier, "arctic:fox");
    assert.equal(client.textures.default, "textures/entity/fox");
    assert.equal(client.geometry.default, "geometry.fox");
    assert.equal(client.animations.walk, "animation.fox.walk");
    assert.equal(client.animations.controller, "controller.animation.fox");
    assert.equal(entity.components["minecraft:health"].max, 12);
    assert.equal(entity.components["minecraft:behavior.random_stroll"].speed_multiplier, 0.8);
    assert.equal(entity.components["minecraft:behavior.look_at_player"].priority, 5);
    await assert.rejects(build(dir, "fabric", false), /Shared model assets required/);
    const neoConfig = projectConfig(dir, "neoforge");
    const neoEntities = await loadEntities(neoConfig);
    assert.throws(() => applyNeoForgeEntities(neoConfig, neoEntities, {}, true), /Shared model assets required/);
    config.mode = "rules";
    config.targets = ["netease"];
    writeFileSync(join(dir, "rimeweave.json"), JSON.stringify(config));
    writeFileSync(
      join(dir, "src", "main.mts"),
      `import {defineMod} from '@dec-development/rimeweave'; export default defineMod(({firstSeen})=>firstSeen(player=>player.message('hello')));`,
    );
    const [cnFile] = await build(dir, "netease", false);
    const cnFiles = unzipSync(readFileSync(cnFile));
    const cnEntity = JSON.parse(strFromU8(cnFiles["behavior_pack/entities/fox.json"]));
    assert.equal(cnEntity.format_version, "1.16.0");
    assert.equal(cnEntity["minecraft:entity"].description.identifier, "arctic:fox");
    assert.ok(cnFiles["resource_pack/entity/fox.entity.json"]);
    config.mode = "runtime";
    config.targets = ["bedrock"];
    writeFileSync(join(dir, "rimeweave.json"), JSON.stringify(config));
    mkdirSync(join(dir, "native", "resource"), { recursive: true });
    writeFileSync(
      join(dir, "native", "resource", "manifest.json"),
      JSON.stringify({
        format_version: 2,
        header: { uuid: "f4f946c5-e4cc-4eb9-9206-2d1f1043dc34", version: [1, 0, 0] },
      }),
    );
    writeFileSync(
      join(dir, "src/entities.mts"),
      `export default [{id:'fox',health:1,size:{width:1,height:1},behaviors:[{kind:'wander',priority:1}]}]`,
    );
    await assert.rejects(build(dir, "bedrock", false), /Wander requires movement/);
    writeFileSync(
      join(dir, "src/entities.mts"),
      `export default [{id:'fox',health:1,size:{width:1,height:1},client:{texture:'textures/x',geometry:'geometry.x',material:123}}]`,
    );
    await assert.rejects(build(dir, "bedrock", false), /Invalid client asset references/);
    writeFileSync(
      join(dir, "src/entities.mts"),
      `export default [{id:'fox',health:1,size:{width:1,height:1},behaviors:[{kind:'lookAtPlayer',priority:1},{kind:'lookAtPlayer',priority:2}]}]`,
    );
    await assert.rejects(build(dir, "bedrock", false), /Duplicate behavior kind/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("native state identifiers survive reordered and extended definitions and event references are checked", () => {
  const c = projectConfig(resolve("examples/rules"));
  const entity: EntityPlan = {id:"fox",health:10,size:{width:1,height:1},movement:0.2,
    stateMachine:{initial:"idle",states:{idle:{movement:0,after:{ticks:40,event:"walk"}},walking:{behaviors:[{kind:"wander",priority:1}]}}},
    events:{walk:{from:["idle"],to:"walking"}},triggers:{interact:"walk"}};
  validateEntityStateMachine(entity);
  const first:Record<string,string|Uint8Array>={},second:Record<string,string|Uint8Array>={};
  bedrockEntities(c,[entity],first,"bedrock");
  entity.stateMachine!.states={extra:{},walking:entity.stateMachine!.states.walking,idle:entity.stateMachine!.states.idle};
  bedrockEntities(c,[entity],second,"bedrock");
  const read=(files:Record<string,string|Uint8Array>)=>JSON.parse(String(files["winter_demo_BP/entities/fox.json"]))["minecraft:entity"];
  assert.equal(read(first).description.properties["winter_demo:state"].default,nativeStateId("idle"));
  assert.equal(read(first).description.properties["winter_demo:state"].default,read(second).description.properties["winter_demo:state"].default);
  assert.equal(read(first).events["winter_demo:walk"].sequence[0].sequence[0].set_property["winter_demo:state"],nativeStateId("walking"));
  assert.equal(read(first).component_groups["winter_demo:rw_state_idle"]["minecraft:timer"].time,2);
  assert.throws(()=>validateEntityStateMachine({...entity,events:{walk:{to:"missing"}}}),/Unknown target state/);
  assert.throws(()=>validateEntityStateMachine({...entity,triggers:{hurt:"missing"}}),/Unknown event/);
  assert.throws(()=>bedrockEntities(c,[entity],{},"netease"),/not implemented/);
});
