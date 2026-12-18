import { createHash } from "node:crypto";
import { build } from "esbuild";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import { entityEntry } from "../../compiler/entities/entry.mts";
import { contentEntry } from "../../compiler/content-entry.mts";
import { particleCaptures } from "../../compiler/particles/captures.mts";
import { entityRuntimePath, eventRuntimePath, particleRuntimePath, contentRuntimePath } from "../../project/paths.mts";

// This module is injected only for Bedrock builds. Direct imports of
// @minecraft/server in the project remain external game-provided modules.
const adapter = `
import { world as nativeWorld, system as nativeSystem, MolangVariableMap } from "@minecraft/server";
import {createEntityBindings,nativeStateId} from ${JSON.stringify(entityRuntimePath.replaceAll("\\", "/"))};
import {createGameEvents} from ${JSON.stringify(eventRuntimePath.replaceAll("\\", "/"))};
import {resolveParticle} from ${JSON.stringify(particleRuntimePath.replaceAll("\\", "/"))};
import {createContentBindings} from ${JSON.stringify(contentRuntimePath.replaceAll("\\", "/"))};
const entityStates = new Map();
function wrapEntity(value) {
  const namespace = value.typeId.split(":")[0];
  return {
    get id() { return value.id; }, get typeId() { return value.typeId; },
    get state() { const state=value.getProperty(namespace + ":state"); return typeof state === "number" ? entityStates.get(value.typeId)?.get(state) : state; },
    triggerEvent(event) { value.triggerEvent(event.includes(":") ? event : namespace + ":" + event); }
  };
}
export const world = {
  __defineEntityStates(typeId,names) { entityStates.set(typeId,new Map(names.map(name=>[nativeStateId(name),name]))); },
  sendMessage(text) { nativeWorld.sendMessage(text); },
  spawnParticle(effect, location, overrides) {
    const {id, variables}=resolveParticle(effect, overrides);
    const {dimension, x, y, z} = location;
    if (!["overworld", "nether", "end"].includes(dimension) || ![x,y,z].every(Number.isFinite)) throw new Error("Invalid particle location");
    const nativeVariables=new MolangVariableMap();
    for (const [name,value] of Object.entries(variables)) nativeVariables.setFloat("variable."+name,value);
    nativeWorld.getDimension(dimension === "end" ? "the_end" : dimension).spawnParticle(id, {x,y,z},nativeVariables);
  },
  spawnEntity(typeId, location) {
    const {dimension, x, y, z} = location;
    if (!["overworld", "nether", "end"].includes(dimension)) throw new Error("Unsupported dimension: " + dimension);
    const value = nativeWorld.getDimension(dimension === "end" ? "the_end" : dimension).spawnEntity(typeId, {x, y, z});
    return wrapEntity(value);
  },
  getEntities(typeId) {
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(typeId)) throw Error("Expected a namespaced entity type");
    return ["overworld", "nether", "the_end"].flatMap(dimension => nativeWorld.getDimension(dimension).getEntities({type:typeId}).map(wrapEntity));
  },
  getPlayers() {
    return nativeWorld.getAllPlayers().map(player => ({
      get id() { return player.id; },
      get name() { return player.name; },
      sendMessage(text) { player.sendMessage(text); },
      runCommand(command) { return player.runCommand(command); }
    }));
  }
};
export const system = {
  runInterval(callback, ticks) { return nativeSystem.runInterval(callback, ticks); },
  clearRun(handle) { nativeSystem.clearRun(handle); }
};
export const particles = Object.freeze({spawn: world.spawnParticle});
function playerSnapshot(id, name) { return Object.freeze({id,name}); }
function blockSnapshot(event, typeId) {
  const block=event.block, {x,y,z}=block.location;
  return Object.freeze({typeId,dimensionId:block.dimension.id,x,y,z});
}
function itemSnapshot(stack,fallback) {return Object.freeze({typeId:stack?.typeId ?? fallback,count:stack?.amount ?? 0});}
const sources = {
  "player.join": [()=>nativeWorld.afterEvents?.playerJoin, e=>({player:playerSnapshot(e.playerId,e.playerName)})],
  "player.leave": [()=>nativeWorld.afterEvents?.playerLeave, e=>({player:playerSnapshot(e.playerId,e.playerName)})],
  "block.break.before": [()=>nativeWorld.beforeEvents?.playerBreakBlock, e=>({player:playerSnapshot(e.player.id,e.player.name),block:blockSnapshot(e,e.block.typeId)})],
  "block.break.after": [()=>nativeWorld.afterEvents?.playerBreakBlock, e=>({player:playerSnapshot(e.player.id,e.player.name),block:blockSnapshot(e,e.brokenBlockPermutation.type.id)})],
  "block.interact.before": [()=>nativeWorld.beforeEvents?.playerInteractWithBlock,e=>({player:playerSnapshot(e.player.id,e.player.name),block:blockSnapshot(e,e.block.typeId)})],
  "item.use.before": [()=>nativeWorld.beforeEvents?.itemUse,e=>({player:playerSnapshot(e.source.id,e.source.name),item:itemSnapshot(e.itemStack)})],
  "item.use.after": [()=>nativeWorld.afterEvents?.itemUse,e=>({player:playerSnapshot(e.source.id,e.source.name),item:itemSnapshot(e.itemStack)})]
};
export const events = createGameEvents({
  supports(name) { return name === "system.tick" || (Object.prototype.hasOwnProperty.call(sources,name) && !!sources[name][0]()); },
  subscribe(name, dispatch) {
    if (name === "system.tick") {
      let tick=0; const handle=nativeSystem.runInterval(()=>dispatch({tick:++tick}),1);
      return ()=>nativeSystem.clearRun(handle);
    }
    const [signalFor, snapshot]=sources[name], signal=signalFor();
    const listener=e=>dispatch(snapshot(e), name.endsWith(".before") ? ()=>{e.cancel=true;} : undefined, e.cancel === true);
    signal.subscribe(listener);
    return ()=>signal.unsubscribe(listener);
  }
});
let contentQueue=[], componentInit=false;
const componentDefinitions=[];
export const __content=createContentBindings(${JSON.stringify("__RIMEWEAVE_MOD_ID__")},events,system,{
  register(kind,id,hooks) {
    componentDefinitions.push({kind,id,hooks});
    if(componentInit)return; componentInit=true;
    nativeWorld.beforeEvents.worldInitialize.subscribe(init=>{
      for(const {kind,id,hooks} of componentDefinitions) {
        const [namespace,name]=id.split(":"), callbacks={};
        const notify=(hook,data)=>contentQueue.push({kind,id,hook,data});
        if(kind==="block") {
          if(hooks.includes("onPlace"))callbacks.onPlace=e=>notify("onPlace",{block:blockSnapshot(e,id),previousTypeId:e.previousBlock.type.id});
          if(hooks.includes("onInteract"))callbacks.onPlayerInteract=e=>{if(e.player)notify("onInteract",{block:blockSnapshot(e,id),player:playerSnapshot(e.player.id,e.player.name)});};
          init.blockComponentRegistry.registerCustomComponent(namespace+":rw_block_"+name,callbacks);
        } else {
          const used=(hook,e,extra={},actor=e.source)=>{if(actor?.typeId==="minecraft:player")notify(hook,{player:playerSnapshot(actor.id,actor.name),item:itemSnapshot(e.itemStack,id),...extra});};
          if(hooks.includes("onUse"))callbacks.onUse=e=>used("onUse",e);
          if(hooks.includes("onConsume"))callbacks.onConsume=e=>used("onConsume",e);
          if(hooks.includes("onUseComplete"))callbacks.onCompleteUse=e=>used("onUseComplete",e);
          if(hooks.includes("onUseOnBlock"))callbacks.onUseOn=e=>used("onUseOnBlock",e,{block:blockSnapshot(e,e.usedOnBlockPermutation.type.id)});
          if(hooks.includes("onHitEntity"))callbacks.onHitEntity=e=>{if(e.hadEffect)used("onHitEntity",e,{target:{id:e.hitEntity.id,typeId:e.hitEntity.typeId}},e.attackingEntity);};
          if(hooks.includes("onMineBlock"))callbacks.onMineBlock=e=>used("onMineBlock",e,{block:blockSnapshot(e,e.minedBlockPermutation.type.id)});
          init.itemComponentRegistry.registerCustomComponent(namespace+":rw_item_"+name,callbacks);
        }
      }
    });
  },
  watch(enabled){if(!enabled)contentQueue=[];},
  equipment(slots){
    const result=[];
    const names={head:"Head",chest:"Chest",legs:"Legs",feet:"Feet",offhand:"Offhand"};
    for(const player of nativeWorld.getAllPlayers()){
      const equipped=player.getComponent("minecraft:equippable");
      if(!equipped)continue;
      const snapshot=playerSnapshot(player.id,player.name);
      for(const slot of slots){
        const stack=equipped.getEquipment(names[slot]);
        result.push({player:snapshot,slot,...(stack?{item:itemSnapshot(stack)}:{})});
      }
    }
    return result;
  },
  drain(){const result=contentQueue;contentQueue=[];return result;}
});
export const entities = createEntityBindings({world, system}, {watch(typeId) {
  const namespace = typeId.split(":")[0];
  let pending = [];
  const listener = event => {
    if (event.id === namespace + ":rw_entity_event" && event.sourceEntity?.typeId === typeId)
      pending.push({entityId:event.sourceEntity.id,eventId:namespace + ":" + event.message});
  };
  nativeSystem.afterEvents.scriptEventReceive.subscribe(listener);
  return {
    drain() { const events=pending; pending=[]; return events; },
    dispose() { nativeSystem.afterEvents.scriptEventReceive.unsubscribe(listener); pending=[]; }
  };
}});
`;

function uuid(key: string) {
  const bytes = createHash("sha1")
    .update(Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex"))
    .update(key)
    .digest();
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  return bytes.toString("hex", 0, 16).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
}

/** Bundle a real JavaScript module executed by the Bedrock scripting engine. */
export async function bedrockRuntime(c: Config, nativeEntityIds?: string[]): Promise<Files> {
  const registry = entityEntry(c, nativeEntityIds);
  const result = await build({
    entryPoints: [c.entry],
    outfile: join(c.root, ".rimeweave", "bedrock-debug", "scripts", "main.js"),
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2020",
    sourcemap: "linked",
    external: ["@minecraft/server"],
    logLevel: "silent",
    inject: registry.inject,
    plugins: [
      particleCaptures(c,"runtime"),
      ...registry.plugins,
      contentEntry(c.root),
      {
        name: "rimeweave-bedrock-runtime",
        setup(builder) {
          builder.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "rimeweave-bedrock",
          }));
          builder.onLoad({ filter: /.*/, namespace: "rimeweave-bedrock" }, () => ({
            contents: adapter.replace('"__RIMEWEAVE_MOD_ID__"',JSON.stringify(c.id)),
            loader: "js",
            resolveDir: c.root,
          }));
        },
      },
    ],
  });
  const version = c.version.split(".").map(Number);
  const part = (key: string) => ({ uuid: uuid("rimeweave:bedrock:" + c.id + ":" + key), version });
  const manifest = {
    format_version: 2,
    header: {
      ...part("header"),
      name: c.name,
      description: c.name,
      min_engine_version: [1, 21, 50],
    },
    modules: [
      { ...part("data"), type: "data" },
      { ...part("script"), type: "script", language: "javascript", entry: "scripts/main.js" },
    ],
    dependencies: [{ module_name: "@minecraft/server", version: "1.16.0" }],
  };
  const prefix = c.id + "_BP/";
  return {
    [prefix + "manifest.json"]: JSON.stringify(manifest, null, 2),
    [prefix + "scripts/main.js"]: result.outputFiles.find((f) => f.path.endsWith("main.js"))!.text,
    [prefix + "scripts/main.js.map"]: result.outputFiles.find((f) =>
      f.path.endsWith("main.js.map"),
    )!.text,
  };
}
