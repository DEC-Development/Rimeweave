import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import {
  loadParticleDefinitions,
  serializeBedrockParticle,
} from "../lib/compiler/particles/registry.mts";
import type { Config } from "../lib/project/types.mts";

test("resource declarations are discovered throughout imported modules without executing gameplay", async () => {
  const root = mkdtempSync(join(tmpdir(), "rimeweave-discovery-"));
  try {
    const src = join(root, "src");
    mkdirSync(src);
    const write = (name: string, text: string) => writeFileSync(join(src, name), text);
    write(
      "resources.mts",
      `import {defineEntity as entity} from "@dec-development/rimeweave/entity";
import * as effects from "@dec-development/rimeweave/particles";
const base={health:20,size:{width:1,height:1}};
export const frost=entity({...base,id:"frost",on:{interact(){throw Error("game callback");}}});
export const snow=effects.defineParticle("demo:snow",{scale:2},{texture:"textures/particle/snow",emitter:{rate:{kind:"instant",count:25}},particle:{lifetime:1,appearance:{size:[({vars})=>vars.scale,0.1]}}});`,
    );
    write("reexports.mts", `export {frost,snow} from "./resources.mts";`);
    write(
      "unused.mts",
      `import {defineEntity} from "@dec-development/rimeweave/entity";defineEntity({id:"unused"});`,
    );
    write(
      "main.mts",
      `import {frost,snow} from "./reexports.mts";
import {defineEntity} from "@dec-development/rimeweave/entity";
import {world,particles} from "@dec-development/rimeweave/runtime";
defineEntity({id:"direct",health:4,size:{width:1,height:1}});
world.sendMessage(frost.id);particles.spawn(snow,{dimension:"overworld",x:0,y:80,z:0});`,
    );
    const project: Config = {
      root,
      entry: join(src, "main.mts"),
      id: "demo",
      name: "Demo",
      version: "1.0.0",
      mode: "runtime",
      targets: ["bedrock"],
    };
    const declarations = await discoverDeclarations(project);
    const entities = await loadEntities(project, declarations.entities);
    assert.deepEqual(
      entities.map((entity) => entity.id),
      ["frost", "direct"],
    );
    assert.equal(typeof entities[0].events?.interact.run, "function");
    const particles = await loadParticleDefinitions(project, declarations.particles);
    assert.deepEqual(
      particles.map((particle) => particle.id),
      ["demo:snow"],
    );
    assert.match(serializeBedrockParticle(particles[0]), /variable\.scale \?\? 2/);
    write(
      "main.mts",
      `import {defineEntity} from "@dec-development/rimeweave/entity";function onTick(){defineEntity({id:"dynamic"});}onTick();`,
    );
    await assert.rejects(discoverDeclarations(project), /outside runtime callbacks/);

    const item = `defineItem({id:"hidden",texture:"textures/item/hidden"})`;
    const imports = `import {defineItem} from "@dec-development/rimeweave/item";`;
    for (const condition of ["enabled &&", "enabled ||", "enabled ??", "enabled &&=", "enabled ||=", "enabled ??="]) {
      write("main.mts", `${imports} let enabled = false; ${condition} ${item};`);
      await assert.rejects(discoverDeclarations(project), /statically imported module.*defineItem/);
    }
    write("main.mts", `${imports} ${item} && console.log("registered");`);
    assert.deepEqual((await discoverDeclarations(project)).items.map((item) => item.id), ["hidden"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});


test("objects inherit defaults and compile state views without executing game hooks", async () => {
  const root = process.cwd();
  const c: Config = {
    root,
    entry: join(root, "src/main.mts"),
    id: "demo",
    name: "Demo",
    version: "1.0.0",
    mode: "runtime",
    targets: ["bedrock"],
  };
  const source = `
    import { item } from "@dec-development/rimeweave/item";
    import { block as makeBlock } from "@dec-development/rimeweave/block";
    import * as mobs from "@dec-development/rimeweave/entity";
    import { itemRef } from "@dec-development/rimeweave/resource";
    const base = {name: "Ore", texture: "textures/ore"};
    const seed = itemRef("seed");
    item(seed, { base, name: "Seed" });
    mobs.entity("bird", { base: { health: 10, size: {width:1, height:1} }, health: 12 });
    const sizes = [[2,3], [4,6], [6,8]];
    function center(w,h) { return {from:[8-w/2,0,8-w/2],to:[8+w/2,h,8+w/2]}; }
    makeBlock("crop", {
      name: "Crop", state: {age: [0,1,2]},
      render(self) {
        const age = self.state.age;
        const [w,h] = sizes[age];
        return {texture: \`textures/stage_\${age}\`, light: age * 4,
          selection: center(w,h),
          drop: age === 2 ? "block" : "none"};
      },
      tickRanges: [{when: self => self.state.age === 1, range:[2,5]}],
      variants: [{when: self => self.state.age > 0 && self.state.age < 2, light: 7}],
      onRandomTick() { ["seed"].map(name => itemRef(name)); throw Error("must not run");}
    });`;
  const { items, blocks, entities } = await discoverDeclarations(c, source);
  const dataBlock = await discoverDeclarations(
    c,
    source +
      `
    makeBlock("mixed", {texture:"textures/mixed", state:{power:[false,true]}, data:{on:false},
      render(self) { return self.data.on ? {light: 9} : {light: 0}; }
    });`,
  );
  assert.ok(dataBlock.blocks[1].states?.rw_view);
  const derived = await discoverDeclarations(
    c,
    source +
      `
    makeBlock("torch", {texture:"textures/torch",state:{level:[0,1,2]},
      computed:{ lit: self => self.state.level > 0 },
      render(self) {
        if (!self.computed.lit) return {light:0};
        return {light:Math.min(15,self.state.level*8)};
      },
      variants:[{when:self=>self.computed.lit,drop:"none"}],
    });`,
  );
  assert.deepEqual(
    derived.blocks[1].variants?.map((v) => [v.when.level, v.light ?? v.drop]),
    [
      [0, 0],
      [1, 8],
      [2, 15],
      [1, "none"],
      [2, "none"],
    ],
  );
  assert.equal(items[0].id, "seed");
  assert.equal(items[0].texture, "textures/ore");
  assert.equal(items[0].displayName, "Seed");
  assert.equal(entities[0].health, 12);
  assert.deepEqual(blocks[0].states, { age: [0, 1, 2] });
  assert.equal(blocks[0].texture, "textures/stage_0");
  assert.deepEqual(blocks[0].tickRanges, [{ when: { age: 1 }, range: [2, 5] }]);
  assert.deepEqual(
    blocks[0].variants?.map((v) => [v.when.age, v.light, v.drop]),
    [
      [0, 0, "none"],
      [1, 4, "none"],
      [2, 8, "block"],
      [1, 7, undefined],
    ],
  );
  assert.deepEqual(blocks[0].variants?.[2].selection?.to, [11, 8, 11]);
  await assert.rejects(
    discoverDeclarations(c, source.replace("age * 4", "Math.random()")),
    /static data/,
  );
});
