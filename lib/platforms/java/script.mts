import { build } from "esbuild";
import type { Config } from "../../project/types.mts";
import { contentEntry } from "../../compiler/content-entry.mts";
import { entityEntry } from "../../compiler/entities/entry.mts";
import { particleCaptures } from "../../compiler/particles/captures.mts";
import { entityRuntimePath, eventRuntimePath, particleRuntimePath, contentRuntimePath } from "../../project/paths.mts";

const path = (value: string) => JSON.stringify(value.replaceAll("\\", "/"));

export function javaRuntimeFacade(global: string, modId="preview") {
  return `import {createEntityBindings} from ${path(entityRuntimePath)};
import {createGameEvents} from ${path(eventRuntimePath)};
import {resolveParticle} from ${path(particleRuntimePath)};
import {createContentBindings} from ${path(contentRuntimePath)};
const nativeWorld = ${global}.world;
export const world = {...nativeWorld, spawnParticle(effect,location,overrides) {
  const {id,variables}=resolveParticle(effect,overrides);
  const {dimension,x,y,z}=location;
  if (!["overworld","nether","end"].includes(dimension)||![x,y,z].every(Number.isFinite)) throw Error("Invalid particle location");
  nativeWorld.spawnParticle(id,location,variables);
}};
export const particles = Object.freeze({spawn: world.spawnParticle});
export const system = ${global}.system;
export const entities = createEntityBindings({world, system}, {watch(typeId) { world.__watchEntityEvents(typeId,true); return {
  drain() { return world.__entityEvents(typeId).map(record => {const [entityId,eventId]=record.split('\\t');return {entityId,eventId};}); },
  dispose() {world.__watchEntityEvents(typeId,false);}
}; }});
const nativeEvents = ${global}.events;
const dispatchers = new Map();
export const events = createGameEvents({
  supports(name) {return nativeEvents.supports(name);},
  subscribe(name,dispatch) {
    let tick = 0;
    dispatchers.set(name,name === "system.tick" ? ()=>dispatch({tick:++tick}) : dispatch);
    nativeEvents.watch(name,true);
    return ()=>{dispatchers.delete(name);nativeEvents.watch(name,false);};
  }
});
export const __content=createContentBindings(${JSON.stringify(modId)},events,system,{
  register(){},watch(enabled){nativeWorld.__watchContentEvents(enabled);},drain(){return nativeWorld.__contentEvents().map(record=>JSON.parse(record));},
  equipment(slots){return nativeWorld.__equipment(slots.join(",")).map(record=>JSON.parse(record));}
});
globalThis.__rimeweaveDispatch = (name,payload) => {
  const dispatch = dispatchers.get(name);
  if (!dispatch) return false;
  if (name === "system.tick") {dispatch();return false;}
  const [id,playerName,typeId,dimensionId,x,y,z] = payload.split('\\t');
  const player = Object.freeze({id,name:playerName});
  const data = name.startsWith("block.") ? {player,block:Object.freeze({typeId,dimensionId,x:Number(x),y:Number(y),z:Number(z)})} : name.startsWith("item.") ? {player,item:Object.freeze({typeId,count:Number(dimensionId)})} : {player};
  let canceled=false;
  dispatch(data,name.endsWith(".before") ? ()=>{canceled=true;} : undefined);
  return canceled;
};
globalThis.__rimeweaveDispose = () => {try {__content.dispose();} finally {try {events.dispose();} finally {entities.dispose();}}};`;
}

/** Bundle the SDK facade against the Java host supplied by ServerAdapter. */
export async function bundleJavaRuntime(c: Config, nativeEntityIds?: string[]): Promise<string> {
  const registry = entityEntry(c, nativeEntityIds);
  const result = await build({
    entryPoints: [c.entry],
    bundle: true,
    write: false,
    format: "iife",
    platform: "neutral",
    target: "es2020",
    sourcemap: "inline",
    logLevel: "silent",
    inject: registry.inject,
    plugins: [
      particleCaptures(c,"runtime"),
      ...registry.plugins,
      contentEntry(c.root),
      {
        name: "rimeweave-java-runtime",
        setup(builder) {
          builder.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "rimeweave-java",
          }));
          builder.onLoad({ filter: /.*/, namespace: "rimeweave-java" }, () => ({
            contents: javaRuntimeFacade("globalThis.__rimeweaveNative",c.id),
            loader: "js",
            resolveDir: c.root,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}
