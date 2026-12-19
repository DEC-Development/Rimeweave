import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadJavaParticles } from "../lib/compiler/particles/assets.mts";
import {
  loadParticleDefinitions,
  serializeBedrockParticle,
} from "../lib/compiler/particles/registry.mts";
import { molang } from "../lib/compiler/particles/molang.mts";
import { compileParticleExpression } from "../lib/compiler/particles/typescript.mts";
import { emitMolang, emitJava } from "../lib/compiler/particles/expression.mts";
import { resolveParticle } from "../sdk/particles.mts";
import {
  javaParticleResources,
  javaParticleSources,
} from "../lib/platforms/java/particle-source.mts";
import { config } from "../lib/project/config.mts";
import type { Files } from "../lib/build/artifacts.mts";
import { resources } from "../lib/build/resources.mts";
import { build } from "../lib/build/build.mts";
import { unzipSync, strFromU8 } from "fflate";

test("TypeScript definitions and Snowstorm imports compile to Java particle registrations, Molang and textures", async () => {
  const project = config(resolve("examples/particles"));
  const definitions = await loadParticleDefinitions(project);
  assert.match(JSON.stringify(definitions[0].document), /\$expression/);
  assert.match(serializeBedrockParticle(definitions[0]), /variable\.scale \?\? 1/);
  assert.match(serializeBedrockParticle(definitions[0]), /variable\.rw_capture_0/);
  const assets = loadJavaParticles(project, definitions);
  assert.deepEqual(
    assets.map((asset) => asset.id),
    ["particles_demo:snow_burst", "particles_demo:snow_fountain"],
  );
  const files: Files = {};
  javaParticleResources(assets, files);
  assert.deepEqual(JSON.parse(String(files["assets/particles_demo/particles/snow_burst.json"])), {
    textures: ["particles_demo:rimeweave/snow_burst"],
  });
  assert.deepEqual(
    files["assets/particles_demo/textures/particle/rimeweave/snow_burst.png"],
    readFileSync(resolve(project.root, "assets/textures/particle/snow.png")),
  );
  for (const target of ["fabric", "neoforge"] as const) {
    const source = javaParticleSources(project.id, assets, target);
    assert.match(source.common, /sendParticles\(type.options\(variables\),x,y,z,1,0,0,0,0\)/);
    assert.match(source.client, /p\.random\(/);
    assert.match(source.client, /p\.age/);
    assert.match(source.client, /p\.variable\("scale",/);
    assert.match(source.client, /p\.variable\("rw_capture_0",/);
    assert.match(source.client, /new Plan\(true/);
    assert.match(source.client, /new Flipbook\(/);
    assert.match(source.client, /new Tint\(null,/);
  }
});

test("particle Molang supports numeric expressions while rejecting executable statements and unknown functions", () => {
  assert.equal(molang("variable.particle_random_1 * 2"), "(p.randoms[0]*(2d))");
  assert.match(molang("Math.random(-1, 1)"), /p\.random/);
  assert.match(molang("v.particle_age < 1 ? 2 : 0"), /\?/);
  assert.throws(() => molang("Math.notAFunction(1)"), /Unsupported/);
  assert.throws(() => molang("v.particle_age; Math.random(0, 1)"), /single Molang/);
  assert.throws(() => molang("System.exit(0)"), /Unsupported/);
});

test("shared assets create a linked Bedrock resource pack and shared Java textures", async () => {
  const root=resolve("examples/particles"), project=config(root);
  const [artifact]=await build(root,"bedrock",false);
  const files=unzipSync(readFileSync(artifact));
  const rp=JSON.parse(strFromU8(files["particles_demo_RP/manifest.json"]));
  const bp=JSON.parse(strFromU8(files["particles_demo_BP/manifest.json"]));
  assert.ok(bp.dependencies.some((dependency:{uuid?:string})=>dependency.uuid===rp.header.uuid));
  assert.ok(files["particles_demo_RP/particles/rimeweave/particles_demo/snow_burst.particle.json"]);
  // Exercise the generated script's dynamic capture at two different spawn times.
  const recorded:Record<string,number>[]=[];
  const sounds: { id: string; options: { pitch: number; volume: number } }[] = [];
  const timers: (()=>void)[] = [];
  const mock={world:{getDimension:()=>({spawnParticle:(id:string,_position:unknown,variables:{values:Record<string,number>})=>{
    if(id==="particles_demo:snow_burst") recorded.push({...variables.values});
  }, playSound(id: string, _position: unknown, options: { pitch: number; volume: number }) {
    sounds.push({ id, options });
  }})},system:{runInterval:(callback:()=>void)=>{timers.push(callback);return timers.length;},clearRun:()=>{}}};
  const globals=globalThis as Record<string,unknown>;
  globals.__rimeweaveParticleTest=mock;
  const native="data:text/javascript;base64,"+Buffer.from(`export const world=globalThis.__rimeweaveParticleTest.world;export const system=globalThis.__rimeweaveParticleTest.system;export class MolangVariableMap { values={};setFloat(k,v){this.values[k]=v;} } export class ItemStack {} export class BlockPermutation {}`).toString("base64");
  try {
    const script=strFromU8(files["particles_demo_BP/scripts/main.js"]).replaceAll('from "@minecraft/server"',`from "${native}"`);
    await import("data:text/javascript;base64,"+Buffer.from(script).toString("base64"));
    assert.ok(timers.length);
    for(let i=0;i<200;i++) for (const tick of timers) tick();
    assert.equal(recorded.length,2);
    assert.equal(recorded[0]["variable.rw_capture_0"],1+Math.sin(1)*0.5);
    assert.equal(recorded[1]["variable.rw_capture_0"],1+Math.sin(2)*0.5);
    assert.equal(recorded[0]["variable.scale"],1.4);
    assert.deepEqual(sounds, Array.from({ length: 2 }, () => ({
      id: "note.harp", options: { pitch: 2 ** (7 / 12), volume: 0.5 },
    })));
  } finally { delete globals.__rimeweaveParticleTest; }
  const java:Files={};
  resources(project,"fabric",java);
  assert.deepEqual(java["assets/particles_demo/textures/particle/snow.png"],readFileSync(resolve(root,"assets/textures/particle/snow.png")));
});

test("TypeScript particle expressions emit Molang and external values retain defaults", () => {
  const expression = compileParticleExpression(
    ({ vars, particle }: { vars: { scale: number }; particle: { age: number } }) =>
      vars.scale * (1 - particle.age),
    { scale: 1 },
  );
  assert.match(emitMolang(expression), /variable\.scale \?\? 1.*1 - variable\.particle_age/);
  assert.match(emitJava(expression), /p\.variable\("scale",/);
  assert.match(
    emitMolang(compileParticleExpression(() => Math.random() * 5, {})),
    /math\.random\(0,1\)/,
  );
  const trig = compileParticleExpression(() => Math.sin(Math.PI / 2), {});
  assert.match(emitJava(trig), /Math\.sin/);
  assert.doesNotMatch(emitJava(trig), /toRadians/);
  assert.match(emitMolang(trig), /math\.sin/);
  assert.throws(() => compileParticleExpression(() => Date.now(), {}), /Unsupported TypeScript/);
  assert.deepEqual(
    resolveParticle({ id: "demo:snow", variables: { scale: 1, count: 50 } }, { scale: 2 }),
    { id: "demo:snow", variables: { scale: 2, count: 50 } },
  );
  assert.throws(
    () => resolveParticle({ id: "demo:snow", variables: { scale: 1 } }, { invalid: 2 }),
    /Unknown particle variable/,
  );
});
