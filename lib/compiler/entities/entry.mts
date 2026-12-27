import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "esbuild";
import type { Config } from "../../project/types.mts";
import { entityRuntimePath } from "../../project/paths.mts";

const path = (value: string) => JSON.stringify(value.replaceAll("\\", "/"));

export function entityEntry(c: Config, nativeEntityIds?: string[], rigs?: import("../content.mts").ContentDefinitions["modelRigs"]): { inject: string[]; plugins: Plugin[] } {
  return {
    inject: c.entities ? ["rimeweave:entity-bindings"] : [],
    plugins: [
      {
        name: "rimeweave-entity-bindings",
        setup(build) {
          build.onResolve({ filter: /^@dec-development\/rimeweave\/entity$/ }, () => ({
            path: "entity", namespace: "rimeweave-entity-api",
          }));
          build.onLoad({ filter: /.*/, namespace: "rimeweave-entity-api" }, () => ({
            contents: `export {ai} from ${path(fileURLToPath(new URL("../../../sdk/entity-ai.mts",import.meta.url)))};
export {surface} from ${path(fileURLToPath(new URL("../../../sdk/surface.mts",import.meta.url)))};
export {motion,definePlayerAnimation} from ${path(fileURLToPath(new URL("../../../sdk/motion.mts",import.meta.url)))};
import {objectDefinition} from ${path(fileURLToPath(new URL("../../../sdk/object.mts",import.meta.url)))};
export function entity(id,options){return defineEntity(objectDefinition("entity",id,options));}
import {bindEntityDefinitions} from ${path(entityRuntimePath)};
import {lowerEntityActions} from ${path(fileURLToPath(new URL("../../../sdk/entity-actions.mts",import.meta.url)))};
import {entities,events} from "@dec-development/rimeweave/runtime";
const registered=new Map();
const rigs=new Map(Object.entries(${JSON.stringify(rigs??{})}));
const nativeIds=${nativeEntityIds ? `new Set(${JSON.stringify(nativeEntityIds)})` : "undefined"};
export function registerEntityDefinitions(definitions) {
  for(const definition of definitions) {
    if(nativeIds && !nativeIds.has(definition.id)) {
      ${c.entities ? "continue;" : 'throw Error("Entity is not registered in this build: " + definition.id);'}
    }
    const previous=registered.get(definition.id);
    if(previous===definition) continue;
    if(previous) throw Error("Duplicate entity id: " + definition.id);
    bindEntityDefinitions(${JSON.stringify(c.id)},[definition],entities,rigs.get(definition.id),events);
    registered.set(definition.id,definition);
  }
}
export function defineEntity(definition) { const result=lowerEntityActions(definition,${JSON.stringify(c.id)}); registerEntityDefinitions([result]); return result; }
export function defineEntities(...definitions) { const results=definitions.map(d=>lowerEntityActions(d,${JSON.stringify(c.id)})); registerEntityDefinitions(results); return results; }`,
            resolveDir: c.root,
            loader: "js",
          }));
          build.onResolve({ filter: /^rimeweave:entity-bindings$/ }, () => ({
            path: "entities",
            namespace: "rimeweave-registry",
          }));
          build.onLoad({ filter: /.*/, namespace: "rimeweave-registry" }, () => ({
            contents: `import definitions from ${path(resolve(c.root, c.entities!))};
import {registerEntityDefinitions} from "@dec-development/rimeweave/entity";
registerEntityDefinitions(definitions);`,
            resolveDir: c.root,
            loader: "js",
          }));
        },
      },
    ],
  };
}
