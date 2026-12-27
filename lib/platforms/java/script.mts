import type { ContentDefinitions } from "../../compiler/content.mts";
import { enchantmentPlans } from "../../compiler/status/validate.mts";
import { build } from "esbuild";
import type { Config } from "../../project/types.mts";
import { contentEntry } from "../../compiler/content-entry.mts";
import { entityEntry } from "../../compiler/entities/entry.mts";
import { projectSources } from "../../compiler/source.mts";
import { entityRuntimePath, eventRuntimePath, particleRuntimePath, particleManagerRuntimePath, contentRuntimePath, hudRuntimePath, gameRuntimePath, gameTypesPath, combatRuntimePath, statusRuntimePath } from "../../project/paths.mts";

const path = (value: string) => JSON.stringify(value.replaceAll("\\", "/"));

export function javaRuntimeFacade(global: string, modId="preview", plans:unknown[]=[]) {
  return `import {createEntityBindings} from ${path(entityRuntimePath)};
import {createGameEvents} from ${path(eventRuntimePath)};
import {resolveParticle} from ${path(particleRuntimePath)};
import {createParticleManager} from ${path(particleManagerRuntimePath)};
import {createContentBindings,createItemAPI} from ${path(contentRuntimePath)};
import {createHudRuntime} from ${path(hudRuntimePath)};
export {action} from ${path(gameRuntimePath)};
import {createGameAccess} from ${path(gameRuntimePath)};
import {createCombat} from ${path(combatRuntimePath)};
import {createStatusRuntime} from ${path(statusRuntimePath)};
export const combat=createCombat(${JSON.stringify(modId)});
import {canonicalDimension} from ${path(gameTypesPath)};
export {vec} from ${path(gameTypesPath)};
const nativeWorld = ${global}.world;
const gameAccess=createGameAccess((op,args)=>JSON.parse(nativeWorld.__game(op,JSON.stringify(args))),info=>nativeWorld.__entityHandle(info.id,info.typeId,info.name),${JSON.stringify(modId)});
function wrap(entity){return gameAccess.entity({id:entity.id,typeId:entity.typeId??'minecraft:player',name:entity.name});}
export const world = {...nativeWorld, typeId:gameAccess.identifier,matchesType:gameAccess.matchesType,matchesTypePrefix:gameAccess.matchesTypePrefix,isLocalType:gameAccess.isLocalType,data:gameAccess.data,getDimension:gameAccess.dimension,getEntity:gameAccess.getEntity,getPlayer:gameAccess.getPlayer,
  __enableGoalDispatch(enabled){nativeEvents.watch("__goal",enabled);},
  getPlayers(){return nativeWorld.getPlayers().map(wrap);},
  spawnEntity(type,location){return wrap(nativeWorld.spawnEntity(type,location));},
  getEntities(type){return nativeWorld.getEntities(type).map(wrap);},
  spawnParticle(effect,location,overrides) {
  const {id,variables}=resolveParticle(effect,overrides);
  const {dimension,x,y,z}=location;
  if (canonicalDimension(dimension)!==dimension||![x,y,z].every(Number.isFinite)) throw Error("Invalid particle location");
  nativeWorld.spawnParticle(id,location,variables);
}};
const itemSource={
  held(playerId,hand){const value=nativeWorld.__held(playerId,hand);return value?JSON.parse(value):undefined;},
  changeHeld(playerId,hand,amount,repair){return nativeWorld.__changeHeld(playerId,hand,amount,repair);}
};
export const items=createItemAPI(itemSource);
export const system = ${global}.system;
export const particles = createParticleManager({spawn:world.spawnParticle},system);
world.spawnParticle=particles.spawn;
export const hud=createHudRuntime(${JSON.stringify(modId)},system,{players:()=>world.getPlayers(),livePlayers:()=>world.getPlayers(),choices:typeof __RIMEWEAVE_CHOICES__!=="undefined"&&__RIMEWEAVE_CHOICES__?(op,args)=>JSON.parse(nativeWorld.__game("player.choices."+op,JSON.stringify(args))):undefined,open:(player,screen)=>nativeWorld.__hud(player,JSON.stringify({screen})),send:(player,frame)=>nativeWorld.__hud(player,JSON.stringify(frame))});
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
export const __status=createStatusRuntime(${JSON.stringify(modId)},"java",world,system,events,(op,args)=>JSON.parse(nativeWorld.__game(op,JSON.stringify(args))),${JSON.stringify(plans)});
export const {attributes,effects,enchantments}=__status;
export const __scripts=gameAccess.scripts;
__scripts.install(system,world.spawnParticle,items);
export const __content=createContentBindings(${JSON.stringify(modId)},events,system,{
  dimension:world.getDimension,
  held:itemSource.held,
  register(){},watch(enabled){nativeWorld.__watchContentEvents(enabled);},drain(){return nativeWorld.__contentEvents().map(record=>JSON.parse(record));},
  equipment(slots){return nativeWorld.__equipment(slots.join(",")).map(record=>JSON.parse(record));}
});
globalThis.__rimeweaveDispatch = (name,payload) => {
  if(name==="__goal"){const {id,goal,phase}=JSON.parse(payload);return entities.dispatchGoal(id,goal,phase);}
  const dispatch = dispatchers.get(name);
  if (!dispatch) return false;
  if (name === "system.tick") {dispatch();return false;}
  if(payload.startsWith('{')){let canceled=false;dispatch(JSON.parse(payload),name.endsWith('.before')?()=>{canceled=true;}:undefined);return canceled;}
  const [id,playerName,typeId,dimensionId,x,y,z] = payload.split('\\t');
  const player = Object.freeze({id,name:playerName});
  const data = name.startsWith("block.") ? {player,block:Object.freeze({typeId,dimensionId,x:Number(x),y:Number(y),z:Number(z)})} : name.startsWith("item.") ? {player,item:Object.freeze({typeId,count:Number(dimensionId)})} : {player};
  let canceled=false;
  dispatch(data,name.endsWith(".before") ? ()=>{canceled=true;} : undefined);
  return canceled;
};
globalThis.__rimeweaveDispose = () => {try {particles.dispose();__scripts.dispose();__status.dispose();combat.dispose();hud.dispose();__content.dispose();} finally {try {events.dispose();} finally {entities.dispose();}}};`;
}

/** Bundle the SDK facade against the Java host supplied by ServerAdapter. */
export async function bundleJavaRuntime(c: Config, nativeEntityIds?: string[],content:ContentDefinitions={blocks:[],items:[]}, fabric=false): Promise<string> {
  return bundleNativeRuntime(c,nativeEntityIds,content,"java",fabric);
}

export async function bundleNativeRuntime(c:Config,nativeEntityIds:string[]|undefined,content:ContentDefinitions,host:"java"|"levilamina",fabric=false):Promise<string>{
  const registry = entityEntry(c, nativeEntityIds, content.modelRigs);
  const result = await build({
    entryPoints: [c.entry],
    bundle: true,
    write: false,
    format: "iife",
    platform: host==="levilamina"?"node":"neutral",
    target: "es2020",
    sourcemap: "inline",
    logLevel: "silent",
    define: { __RIMEWEAVE_FABRIC__: String(fabric), __RIMEWEAVE_CHOICES__: String(host === "java" && !!content.choices) },
    inject: registry.inject,
    plugins: [
      projectSources(c,"runtime"),
      ...registry.plugins,
      contentEntry(c.root, content.blocks),
      {
        name: "rimeweave-java-runtime",
        setup(builder) {
          builder.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "rimeweave-java",
          }));
          builder.onLoad({ filter: /.*/, namespace: "rimeweave-java" }, () => ({
            contents: javaRuntimeFacade("globalThis.__rimeweaveNative",c.id,enchantmentPlans(c,content)),
            loader: "js",
            resolveDir: c.root,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}
