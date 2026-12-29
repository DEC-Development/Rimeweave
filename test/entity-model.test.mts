import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { config } from "../lib/project/config.mts";
import { rgbaPng } from "../lib/compiler/ui/png.mts";
import { javaEntityModel } from "../lib/platforms/java/entities/entity-model.mts";

test("Java uses the zombie skin height for the humanoid UVs", (t) => {
  const root = mkdtempSync(join(tmpdir(), "rw-zombie-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const c = { ...config(resolve("examples/entity-visuals"), "fabric"), root };
  const dir = join(root, "assets/textures/entity");
  mkdirSync(dir, { recursive: true });
  const texture = `${c.id}:textures/entity/warrior.png` as const;
  const render = (layer: string) => javaEntityModel(c, {
    id: "warrior", health: 18, size: { width: 0.6, height: 1.8 },
    appearance: { model: "layer", layer, texture },
  }, 0)!.source;
  const skin = join(dir, "warrior.png");
  writeFileSync(skin, rgbaPng(64, 32, new Uint8Array(64 * 32 * 4)));
  for (const layer of ["HUSK", "ZOMBIE"])
    assert.match(render(layer), /LayerDefinition.create\(HumanoidModel.createMesh\(CubeDeformation.NONE,0f\),64,32\).bakeRoot\(\)/);
  writeFileSync(skin, rgbaPng(64, 64, new Uint8Array(64 * 64 * 4)));
  assert.match(render("HUSK"), /ctx.bakeLayer\(ModelLayers.HUSK\)/);
});

test("Java preserves Bedrock face selection, signed UVs and static cube pivots", (t) => {
  const root = mkdtempSync(join(tmpdir(), "rw-entity-model-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const models = join(root, "assets/models");
  mkdirSync(models, { recursive: true });
  const side = {
    origin: [0, 6, -1], size: [4, 2, 4],
    uv: { east: { uv: [7, 3], uv_size: [-4, 2] } },
  };
  const geometry = {
    description: { identifier: "geometry.test", texture_width: 16, texture_height: 16 },
    bones: [{
      name: "body", pivot: [2, 8, 1], rotation: [0, 90, 0], mirror: true,
      cubes: [
        { ...side, mirror: false }, side,
        { origin: [4, 8, -3], size: [4, 2.5, 2], rotation: [0, 0, 90], uv: [0, 0] },
      ],
    }],
  };
  writeFileSync(join(models, "test.geo.json"), JSON.stringify({ "minecraft:geometry": [geometry] }));
  const c = { ...config(resolve("examples/entity-visuals"), "fabric"), root };
  const { source } = javaEntityModel(c, {
    id: "test", health: 1, size: { width: 1, height: 1 },
    client: { geometry: geometry.description.identifier, texture: "textures/test" },
  }, 0)!;
  // A single east face moves across X with the mirror, including its outward normal.
  const meshes = Array.from(source.matchAll(/buildMESH_0_\d+\(\)\{return new float\[\]\{([^}]+)\}/g), (match) =>
    match[1].split(",").map((n, i) => parseFloat(n) * (i % 8 < 5 ? 16 : 1)),
  );
  assert.deepEqual(meshes.map((m) => m.length), [32, 32]);
  assert.deepEqual(meshes[0].slice(0, 8), [-2, 0, -2, 3, 3, -1, 0, 0]);
  assert.deepEqual(meshes[1].slice(0, 8), [2, 0, 2, 7, 3, 1, 0, 0]);
  assert.ok(source.includes(`PartPose.offsetAndRotation(2f,16f,1f,0f,${Math.PI / 2}f,0f)`));
  // The 2.5-high box rotates about (6, 9.25, -2) and samples two texels vertically.
  assert.ok(source.includes(".mirror(true).addBox(-2f,-1f,-1f,4f,2f,2f,new CubeDeformation(0f,0.25f,0f))"));
  assert.ok(source.includes(`PartPose.offsetAndRotation(4f,-1.25f,-3f,0f,0f,${Math.PI / 2}f)`));
});
