import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { create } from "../lib/create.mts";
import { build } from "../lib/build.mts";
import { config as projectConfig } from "../lib/compiler.mts";
import { loadEntities } from "../lib/entities.mts";
import { applyNeoForgeEntities } from "../lib/targets/neoforge-entities.mts";

test("entity definitions register behavior for Bedrock and Java renderer choices are explicit", async () => {
  const root = mkdtempSync(resolve("test", "entity-"));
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
export default defineEntities(defineEntity({id:'fox',health:12,size:{width:0.7,height:0.8},movement:0.25,client:{texture:'textures/entity/fox',geometry:'geometry.fox'},behaviors:[{kind:'wander',priority:4,speedMultiplier:0.8},{kind:'lookAtPlayer',priority:5}]}));`,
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
    assert.equal(entity.components["minecraft:health"].max, 12);
    assert.equal(entity.components["minecraft:behavior.random_stroll"].speed_multiplier, 0.8);
    assert.equal(entity.components["minecraft:behavior.look_at_player"].priority, 5);
    await assert.rejects(build(dir, "fabric", false), /needs java: \{ model: 'pig' \}/);
    const neoConfig = projectConfig(dir, "neoforge");
    const neoEntities = await loadEntities(neoConfig);
    assert.throws(() => applyNeoForgeEntities(neoConfig, neoEntities, {}, true), /needs java: \{ model: 'pig' \}/);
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
