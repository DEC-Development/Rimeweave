import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "../lib/build/build.mts";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { catalog } from "../lib/wiki/compile.mts";
import { createModel, createTerrain } from "@dec-development/rimeweave/simulator/three";
import { VoxelWorld } from "@dec-development/rimeweave/simulator";
import { Texture, MeshLambertMaterial, Box3 } from "three";

test("offline Wiki uses authored texture data and samples the real named bone motion", async () => {
  const c = config(resolve("examples/lanternwake"));
  const data = await catalog(c, await discoverDeclarations(c));
  const whale = data.entries.find((e) => e.id === "whale")!;
  assert.equal(whale.title, "夜航鲸");
  const faces = ["grass_block_top", "grass_block_side", "dirt"].map(
    (name) => data.textures["textures/blocks/" + name + ".png"],
  );
  assert.equal(new Set(faces).size, 3);
  for (const src of faces) assert.match(src, /^data:image\/png;base64,/);
  assert.match(data.textures[whale.texture!], /^data:image\/png;base64,/);
  const clip = whale.clips.find((c) => c.id.endsWith(".drift"))!;
  const t = new Texture(),
    model = createModel(whale.model!, t);
  const bounds = new Box3().setFromObject(model.root);
  assert.ok(!bounds.isEmpty());
  model.pose([clip], 0);
  const y = model.bones.get("body")!.position.y;
  const fin = model.bones.get("east")!.rotation.z;
  model.pose([clip], 2);
  assert.equal(model.bones.get("body")!.position.y - y, 6);
  assert.notEqual(model.bones.get("east")!.rotation.z, fin);
  model.dispose();
  t.dispose();
});

test("wiki-only and alongside a pack, offline data cannot terminate the script tag", async (t) => {
  const root = mkdtempSync(resolve("test", "wiki-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "assets/wiki"), { recursive: true });
  writeFileSync(
    join(root, "rimeweave.json"),
    JSON.stringify({
      id: "wiki_mod",
      name: "Snow </script><script>alert(1)</script>",
      version: "1.0.0",
      targets: ["bedrock"],
      entry: "src/main.mts",
    }),
  );
  writeFileSync(
    join(root, "src/main.mts"),
    'import {defineMod} from "@dec-development/rimeweave";export default defineMod(r=>r.firstSeen(p=>p.message("Snow")));',
  );
  writeFileSync(
    join(root, "assets/wiki/world.json"),
    JSON.stringify({
      version: 1,
      spawn: { x: 0, y: 1, z: 0 },
      blocks: [{ x: 0, y: 0, z: 0, id: "minecraft:stone" }],
    }),
  );
  const override = readFileSync(resolve("lib/wiki/tiles/sand.png"));
  mkdirSync(join(root, "assets/textures/blocks"), { recursive: true });
  writeFileSync(join(root, "assets/textures/blocks/stone.png"), override);
  const [file] = await build(root, "wiki", false);
  const html = readFileSync(file, "utf8");
  assert.ok(file.endsWith("-wiki.html"));
  assert.match(html, /^<!doctype html>/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+stylesheet|<script>alert\(1\)/);
  const data = JSON.parse(html.match(/id="catalog">(.+?)<\/script>/)![1]);
  assert.equal(data.world.blocks.length, 1);
  assert.equal(
    data.textures["textures/blocks/stone.png"],
    "data:image/png;base64," + override.toString("base64"),
  );
  assert.equal(data.rules.rules[0].actions[0].text, "Snow");
  const outputs = await build(root, "bedrock", false, { wiki: true });
  assert.equal(outputs.length, 2);
  assert.ok(outputs.some((p) => p.endsWith(".mcaddon")));
});

test("creative destinations retain tabs and voxel terrain rebuilds only the affected chunk", async () => {
  const c = config(resolve("examples/creative"));
  const data = await catalog(c, await discoverDeclarations(c));
  assert.ok(data.entries.some((e) => e.group && e.tab));
  const world = new VoxelWorld();
  world.setBlock(0, 0, 0, "stone");
  world.setBlock(16, 0, 0, "stone");
  const material = new MeshLambertMaterial();
  const terrain = createTerrain(world, () => ({ material }));
  assert.equal(terrain.root.children.length, 2);
  const untouched = terrain.root.children[1];
  world.setBlock(0, 0, 0, "minecraft:air");
  terrain.rebuild({ x: 0, z: 0 });
  assert.equal(terrain.root.children.length, 1);
  assert.equal(terrain.root.children[0], untouched);
  terrain.dispose();
  material.dispose();
});
