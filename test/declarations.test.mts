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
