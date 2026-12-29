import { scaleFactors } from "./entities/player-scale.mts";
import { emitWorldView } from "./world-view/resources.mts";
import {choiceSource} from "./ui/choices.mts";
import { propertyLayout } from "./entities/property-layout.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import { enchantmentPlans } from "../../compiler/status/validate.mts";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import { entityEntry } from "../../compiler/entities/entry.mts";
import { storagePlans, legacyStorageIcons } from "./storage/storage.mts";
import { bedrockStorageSource } from "./storage/legacy-storage.mts";
import { nativeStorageSource } from "./storage/native-storage.mts";
import { bedrockEngine,bedrockServerVersion,nativeBlockEntities } from "./version.mts";
import { behaviorPackDependencies } from "./pack.mts";
import { bedrockProjectilePlans, bedrockProjectileRuntime } from "./content/projectiles.mts";
import { bedrockWearPlans, bedrockWearSource } from "./content/tool-runtime.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import { contentEntry } from "../../compiler/content-entry.mts";
import { projectSources } from "../../compiler/source.mts";
import { entityRuntimePath, eventRuntimePath, particleRuntimePath, particleManagerRuntimePath, contentRuntimePath, hudRuntimePath, gameRuntimePath, gameTypesPath, combatRuntimePath, statusRuntimePath } from "../../project/paths.mts";
import { bedrockSurfaces, bedrockCaptureOperation } from "./runtime/render.mts";
import { gameSource } from "./runtime/game-source.mts";
import { titlePacket } from "../../../sdk/ui/title-packet.mts";

// This module is injected only for Bedrock builds. Direct imports of
// @minecraft/server in the project remain external game-provided modules.
const adapter = (storageSource: string, surfaces?: ReturnType<typeof bedrockSurfaces>, screens=false, sync="", choices=false) => `
${sync}
${screens ? 'import {openScreen} from "./screens.js";' : ""}
__RIMEWEAVE_STORAGE_IMPORT__
import * as serverApi from "@minecraft/server";
import { world as nativeWorld, system as nativeSystem, MolangVariableMap, ItemStack, BlockPermutation } from "@minecraft/server";
export {action} from ${JSON.stringify(gameRuntimePath.replaceAll("\\", "/"))};
import {createGameAccess} from ${JSON.stringify(gameRuntimePath.replaceAll("\\", "/"))};
import {createCombat} from ${JSON.stringify(combatRuntimePath.replaceAll("\\", "/"))};
import {createStatusRuntime} from ${JSON.stringify(statusRuntimePath.replaceAll("\\", "/"))};
export const combat=createCombat("__RIMEWEAVE_MOD_ID__");
import {canonicalDimension} from ${JSON.stringify(gameTypesPath.replaceAll("\\", "/"))};
export {vec} from ${JSON.stringify(gameTypesPath.replaceAll("\\", "/"))};
import {createEntityBindings,nativeStateId} from ${JSON.stringify(entityRuntimePath.replaceAll("\\", "/"))};
import {createGameEvents} from ${JSON.stringify(eventRuntimePath.replaceAll("\\", "/"))};
import {resolveParticle} from ${JSON.stringify(particleRuntimePath.replaceAll("\\", "/"))};
import {createParticleManager} from ${JSON.stringify(particleManagerRuntimePath.replaceAll("\\", "/"))};
import {createContentBindings,createItemAPI} from ${JSON.stringify(contentRuntimePath.replaceAll("\\", "/"))};
import {createHudRuntime} from ${JSON.stringify(hudRuntimePath.replaceAll("\\", "/"))};
const entityStates = new Map();
let scannedDimensions = false;
let lastPlayerScan;
function loadedDimensions() {
  // Other packs register their dimensions during startup, after module evaluation.
  if (!scannedDimensions) {
    for (const id of __RW_DIMENSIONS__) dimensionIds.add(id);
    for (const type of serverApi.DimensionTypes?.getAll() ?? []) dimensionIds.add(canonicalDimension(type.typeId));
    scannedDimensions = true;
  }
  // Some Script API versions enumerate only vanilla types. Discover visiting
  // players' dimensions once per tick, even when a saved whale already exists.
  if (lastPlayerScan !== nativeSystem.currentTick) {
    lastPlayerScan = nativeSystem.currentTick;
    for (const player of nativeWorld.getAllPlayers()) dimensionIds.add(canonicalDimension(player.dimension.id));
  }
  return dimensionIds;
}
${storageSource}
const storageInventory=__RIMEWEAVE_STORAGE_INSTALL__(nativeWorld,nativeSystem,__RIMEWEAVE_STORAGE_PLANS__,__RIMEWEAVE_STORAGE_FORM__,(id,data)=>contentQueue.push({kind:"block",id,hook:"onContainerChange",data}),__RIMEWEAVE_STORAGE_ICONS__,__RIMEWEAVE_DDUI__,__RIMEWEAVE_ITEM_NAMES__);
${surfaces ? "import {createSurfaceStream} from "+JSON.stringify(join(import.meta.dirname,"runtime/surface-stream.mts").replaceAll("\\","/"))+";\nconst streamSurface=createSurfaceStream(nativeSystem);\nconst surfaceTextures="+surfaces.table+",surfaceSheets="+surfaces.sheets+";\n"+gameSource(surfaces.operation, bedrockCaptureOperation, !!sync) : gameSource("", "", !!sync)}
function wrapEntity(value) {return gameAccess.entity(identity(value));}
export const world = {
  typeId:gameAccess.identifier,matchesType:gameAccess.matchesType,matchesTypePrefix:gameAccess.matchesTypePrefix,isLocalType:gameAccess.isLocalType,data:gameAccess.data,getDimension:gameAccess.dimension,getEntity:gameAccess.getEntity,getPlayer:gameAccess.getPlayer,
  __setGoalActive(entity,id,active){nativeEntity(entity.id).setProperty("__RIMEWEAVE_MOD_ID__"+":rw_goal_"+id,active);},
  __defineEntityStates(typeId,names) { entityStates.set(typeId,new Map(names.map(name=>[nativeStateId(name),name]))); },
  sendMessage(text) { nativeWorld.sendMessage(text); },
  spawnParticle(effect, location, overrides) {
    const {id, variables}=resolveParticle(effect, overrides);
    const {dimension, x, y, z} = location;
    if (![x,y,z].every(Number.isFinite)) throw new Error("Invalid particle location");
    const nativeVariables=new MolangVariableMap();
    for (const [name,value] of Object.entries(variables)) nativeVariables.setFloat("variable."+name,value);
    nativeDimension(canonicalDimension(dimension)).spawnParticle(id, {x,y,z},nativeVariables);
  },
  spawnEntity(typeId, location) {
    const {dimension, x, y, z} = location;
    const value = nativeDimension(canonicalDimension(dimension)).spawnEntity(typeId, {x, y, z});
    return wrapEntity(value);
  },
  getEntities(typeId) {
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(typeId)) throw Error("Expected a namespaced entity type");
    return Array.from(loadedDimensions()).flatMap(id => nativeDimension(id).getEntities({type:typeId}).map(wrapEntity));
  },
  getPlayers() {
    return nativeWorld.getAllPlayers().map(wrapEntity);
  }
};
export const system = {
  runInterval(callback, ticks) { return nativeSystem.runInterval(callback, ticks); },
  clearRun(handle) { nativeSystem.clearRun(handle); }
};
${choices ? choiceSource("__RW_CHOICE_ID__") : ""}
export const hud=createHudRuntime(${JSON.stringify("__RIMEWEAVE_MOD_ID__")},system,{
  ${choices ? "choices," : ""}
  refresh:true,players:()=>nativeWorld.getAllPlayers(),livePlayers:()=>world.getPlayers(),
  ${screens ? "open(id,screen){nativeSystem.run(()=>openScreen(nativeWorld.getAllPlayers().find(player=>player.id===id),screen));}," : ""}
  send(id,frame,wire){const player=nativeWorld.getAllPlayers().find(player=>player.id===id);if(player)player.onScreenDisplay.setTitle(wire,{fadeInDuration:0,stayDuration:${titlePacket.stayTicks},fadeOutDuration:0});}
});
export const particles = createParticleManager({spawn:world.spawnParticle},system);
world.spawnParticle=particles.spawn;
function playerSnapshot(id, name) { return Object.freeze({id,name}); }
function blockSnapshot(event, typeId) {
  const block=event.block, {x,y,z}=block.location;
  return Object.freeze({typeId,dimensionId:block.dimension.id,x,y,z});
}
function itemSnapshot(stack,fallback) {return Object.freeze(toolItemSnapshot(stack)??{typeId:fallback,count:0});}
function damageSnapshot(e,entity){return {entity:identity(entity),source:e.damageSource.damagingEntity?identity(e.damageSource.damagingEntity):undefined,cause:e.damageSource.cause,...e.damage!==undefined&&{amount:e.damage}};}
const sources = {
  "entity.hurt.before": [()=>nativeWorld.beforeEvents?.entityHurt,e=>damageSnapshot(e,e.hurtEntity)],
  "entity.hurt.after": [()=>nativeWorld.afterEvents?.entityHurt,e=>damageSnapshot(e,e.hurtEntity)],
  "entity.death": [()=>nativeWorld.afterEvents?.entityDie,e=>({...damageSnapshot(e,e.deadEntity),tags:e.deadEntity.getTags(),position:e.deadEntity.location,dimensionId:dimensionId(e.deadEntity.dimension)})],
  "entity.load": [()=>nativeWorld.afterEvents?.entityLoad,e=>({entity:identity(e.entity)})],
  "entity.spawn": [()=>nativeWorld.afterEvents?.entitySpawn,e=>({entity:identity(e.entity)})],
  "block.place.after": [()=>nativeWorld.afterEvents?.playerPlaceBlock,e=>({player:playerSnapshot(e.player.id,e.player.name),block:blockSnapshot(e,e.block.typeId)})],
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
const enchantmentPlans=__RIMEWEAVE_ENCHANT_PLANS__;
export const __status=createStatusRuntime("__RIMEWEAVE_MOD_ID__","bedrock",world,system,events,gameOperation,enchantmentPlans);
export const {attributes,effects,enchantments}=__status;
if(enchantmentPlans.length)nativeSystem.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=="__RIMEWEAVE_MOD_ID__"+":enchant"||event.sourceEntity?.typeId!=="minecraft:player")return;
  const [id,level,slot,...extra]=event.message.trim().split(/\\s+/);
  const entity=wrapEntity(event.sourceEntity);
  try{
    if(extra.length||!/^\\d+$/.test(level??"")||!__status.applyEnchantmentById(entity,id,Number(level),slot))entity.sendMessage("Enchantment application rejected.");
  }catch(error){entity.sendMessage(String(error));}
});
let contentQueue=[], componentInit=false;
${bedrockWearSource}
const wearSubscriptions=new Map(), projectileSubscriptions=new Map();
${bedrockProjectileRuntime}
installProjectileEvents(nativeWorld,nativeSystem,__RIMEWEAVE_PROJECTILE_PLANS__,(kind,id,hook,data)=>{
  if((kind==="projectile"?projectileSubscriptions:wearSubscriptions).get(id)?.has(hook))contentQueue.push({kind,id,hook,data});
});
const notifyWear=(id,hook,data)=>{if(wearSubscriptions.get(id)?.has(hook))contentQueue.push({kind:"item",id,hook,data});};
installToolWear(nativeWorld,nativeSystem,__RIMEWEAVE_WEAR_PLANS__,notifyWear);
const itemSource={
  held(playerId,hand){
    const player=nativeWorld.getAllPlayers().find(value=>value.id===playerId);
    return toolItemSnapshot(heldSlot(player,hand)?.getItem());
  },
  changeHeld(playerId,hand,amount,repair){
    const player=nativeWorld.getAllPlayers().find(value=>value.id===playerId);
    const stack=heldSlot(player,hand)?.getItem();
    if(!stack||!stack.typeId.startsWith("__RIMEWEAVE_MOD_ID__"+":"))return 0;
    return modifyHeldDurability(player,hand,amount,repair,repair?"repair":"script",notifyWear,stack.typeId);
  }
};
export const items=createItemAPI(itemSource);
const componentDefinitions=[];
export const __scripts=gameAccess.scripts;
__scripts.install(system,world.spawnParticle,items);
export const __content=createContentBindings(${JSON.stringify("__RIMEWEAVE_MOD_ID__")},events,system,{
  nativePlacement:true,
  dimension:world.getDimension,
  held:itemSource.held,
  register(kind,id,hooks) {
    if(kind==="projectile"){projectileSubscriptions.set(id,new Set(hooks));return;}
    if(kind==="item")wearSubscriptions.set(id,new Set(hooks));
    componentDefinitions.push({kind,id,hooks});
    if(componentInit)return; componentInit=true;
    (nativeWorld.beforeEvents.worldInitialize??nativeSystem.beforeEvents.startup).subscribe(init=>{
      for(const {kind,id,hooks} of componentDefinitions) {
        const [namespace,name]=id.split(":"), callbacks={};
        const notify=(hook,data)=>contentQueue.push({kind,id,hook,data});
        if(kind==="block") {
          if(hooks.includes("onRandomTick"))callbacks.onRandomTick=e=>notify("onRandomTick",{block:blockSnapshot(e,id)});
          if(hooks.includes("onTick")){
            const onTick=e=>notify("onTick",{block:blockSnapshot(e,id)});
            if(__RW_SEPARATE_BLOCK_TICKS__)init.blockComponentRegistry.registerCustomComponent(namespace+":rw_tick_"+name,{onTick});
            else callbacks.onTick=onTick;
          }
          if(hooks.includes("onPlace"))callbacks.onPlace=e=>notify("onPlace",{block:blockSnapshot(e,id),previousTypeId:e.previousBlock.type.id});
          if(hooks.includes("onInteract"))callbacks.onPlayerInteract=e=>{if(e.player)notify("onInteract",{block:blockSnapshot(e,id),player:playerSnapshot(e.player.id,e.player.name)});};
          if(Object.keys(callbacks).length)init.blockComponentRegistry.registerCustomComponent(namespace+":rw_block_"+name,callbacks);
        } else {
          let useTick=-1;
          const uses=new Map();
          const used=(hook,e,extra={},actor=e.source)=>{
            if(actor?.typeId!=="minecraft:player")return;
            const data={player:playerSnapshot(actor.id,actor.name),item:itemSnapshot(e.itemStack,id),...extra};
            if(e.itemStack?.maxAmount===1 && ["onUse","onUseOnBlock","onHitEntity","onMineBlock"].includes(hook)){
              const key=namespace+":instance",expected=e.itemStack.getDynamicProperty(key);
              const hands=hook==="onUse"||hook==="onUseOnBlock"?["mainhand","offhand"]:["mainhand"];
              const slots=hands.map(hand=>({hand,slot:heldSlot(actor,hand)}))
                .map(v=>({...v,stack:v.slot?.getItem()}))
                .filter(v=>v.stack?.typeId===id&&v.stack.getDynamicProperty(key)===expected);
              if(slots.length===1){
                const {hand,slot,stack}=slots[0];
                data.hand=hand;
                data.token=expected??actor.id+"-"+Date.now()+"-"+Math.random();
                if(!expected){stack.setDynamicProperty(key,data.token);slot.setItem(stack);}
              }
            }
            // A block interaction can also raise the generic use callback in the same tick.
            if((hook==="onUse"||hook==="onUseOnBlock") && hooks.includes("onUse") && hooks.includes("onUseOnBlock")){
              if(useTick!==nativeSystem.currentTick){uses.clear();useTick=nativeSystem.currentTick;}
              const key=actor.id+":"+data.hand,previous=uses.get(key);
              if(previous && previous.hook!==hook && contentQueue.includes(previous)){
                if(hook==="onUseOnBlock")Object.assign(previous,{hook,data});
                return;
              }
              const event={kind,id,hook,data};
              uses.set(key,event);contentQueue.push(event);return;
            }
            notify(hook,data);
          };
          if(hooks.includes("onUse"))callbacks.onUse=e=>used("onUse",e);
          if(hooks.includes("onConsume"))callbacks.onConsume=e=>used("onConsume",e);
          if(hooks.includes("onUseComplete"))callbacks.onCompleteUse=e=>used("onUseComplete",e);
          if(hooks.includes("onUseOnBlock"))callbacks.onUseOn=e=>used("onUseOnBlock",e,{block:blockSnapshot(e,e.usedOnBlockPermutation.type.id)});
          if(hooks.includes("onHitEntity"))callbacks.onHitEntity=e=>{if(e.hadEffect)used("onHitEntity",e,{target:{id:e.hitEntity.id,typeId:e.hitEntity.typeId}},e.attackingEntity);};
          if(hooks.includes("onMineBlock"))callbacks.onMineBlock=e=>used("onMineBlock",e,{block:blockSnapshot(e,e.minedBlockPermutation.type.id)});
          if(Object.keys(callbacks).length)init.itemComponentRegistry.registerCustomComponent(namespace+":rw_item_"+name,callbacks);
        }
      }
    });
  },
  watch(enabled){if(!enabled){contentQueue=[];wearSubscriptions.clear();projectileSubscriptions.clear();}},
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
export async function bedrockRuntime(c: Config, nativeEntityIds?: string[], content:ContentDefinitions={blocks:[],items:[]}, statusOnly=false, entities: EntityPlan[]=[]): Promise<Files> {
  const layouts = Object.fromEntries(entities.flatMap(entity => {
    const layout = propertyLayout(c.id, entity);
    return Object.keys(layout.defaults).length ? [[c.id + ":" + entity.id, layout]] : [];
  }));
  const sync = Object.keys(layouts).length ? `
import {createPropertySync} from ${JSON.stringify(join(import.meta.dirname,"runtime/property-sync.mts").replaceAll("\\","/"))};
const propertySync = createPropertySync("__RIMEWEAVE_MOD_ID__", ${JSON.stringify(layouts)});
nativeWorld.afterEvents.entityRemove.subscribe(e => propertySync.remove(e.removedEntityId));
nativeWorld.afterEvents.playerLeave.subscribe(e => propertySync.leave(e.playerId));
` : "";
  const registry = entityEntry(c, nativeEntityIds, content.modelRigs);
  const behaviorContent=statusOnly?{blocks:[],items:[]}:content;
  const statusEntry=[
    'import {defineEffect} from "@dec-development/rimeweave/effects";',
    'import {defineEnchantment} from "@dec-development/rimeweave/enchantments";',
    'import {defineItem} from "@dec-development/rimeweave/item";',
    ...(content.effects??[]).map(e=>"defineEffect("+JSON.stringify(e)+");"),
    ...(content.enchantments??[]).map(e=>"defineEnchantment("+JSON.stringify(e)+");"),
    ...content.items.filter(item=>item.food?.effects?.length).map(item=>"defineItem("+JSON.stringify({id:item.id,food:item.food})+");"),
  ].join("\n");
  const plans = storagePlans(c, behaviorContent);
  const itemNames = plans.length ? Object.fromEntries(
    [...behaviorContent.items, ...behaviorContent.blocks].filter(b => b.displayName)
      .map(b => [c.id + ":" + b.id, b.displayName]),
  ) : {};
  const ddui = plans.some(p => p.live);
  const storageSource = nativeBlockEntities(c) ? nativeStorageSource(ddui) : bedrockStorageSource(ddui);
  const forms = plans.some(p => p.container && !p.live && (!nativeBlockEntities(c) || p.display));
  const choices=!!content.choices && !statusOnly;
  const storageImports = [
    forms || choices ? 'import {ActionFormData} from "@minecraft/server-ui";' : "",
    ddui ? 'import * as DDUI from "@minecraft/server-ui";' : "",
    !nativeBlockEntities(c) && plans.some(p => p.container) ? 'import {StructureSaveMode} from "@minecraft/server";' : "",
  ].join("\n");
  const surfaces=content.rendering ? bedrockSurfaces(c) : undefined;
  const worldViews=content.worldViews && !statusOnly && content.rendering && (bedrockEngine(c)[1]>21 || (bedrockEngine(c)[1]===21 && bedrockEngine(c)[2]>=120));
  const result = await build({
    ...(statusOnly?{stdin:{contents:statusEntry,resolveDir:c.root,sourcefile:"status.mts",loader:"ts" as const}}:{entryPoints:[c.entry]}),
    outfile: join(c.root, ".rimeweave", "bedrock-debug", "scripts", "main.js"),
    define: {
      __RW_SCALE_FACTORS__: JSON.stringify(content.playerScale ? scaleFactors : []),
      __RW_PLAYER_SCALE__: String(!!content.playerScale && !statusOnly),
      __RIMEWEAVE_BEDROCK__: "true",
      __RW_SEPARATE_BLOCK_TICKS__: String(nativeBlockEntities(c)),
      __RW_VIEW_ENTITY__: JSON.stringify(c.id + ":rw_world_view"),
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2020",
    sourcemap: "linked",
    external: ["@minecraft/server","@minecraft/server-ui"],
    logLevel: "silent",
    inject: worldViews ? [join(import.meta.dirname,"world-view/runtime.mts"),...registry.inject] : registry.inject,
    plugins: [
      projectSources(c,"runtime"),
      ...registry.plugins,
      contentEntry(c.root, content.blocks),
      {
        name: "rimeweave-bedrock-runtime",
        setup(builder) {
          builder.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "rimeweave-bedrock",
          }));
          builder.onResolve({ filter: /^\.\/screens\.js$/, namespace: "rimeweave-bedrock" }, () => ({
            path: "./screens.js", external: true,
          }));
          builder.onLoad({ filter: /.*/, namespace: "rimeweave-bedrock" }, () => ({
            contents: adapter(storageSource,surfaces,!!content.screens?.length && !statusOnly,sync,choices).replaceAll("__RW_CHOICE_ID__",c.id).replace("__RW_DIMENSIONS__",JSON.stringify((content.dimensions??[]).map(w=>c.id+":"+w.id))).replace("__RIMEWEAVE_GAME_MODE_STYLE__",(nativeBlockEntities(c)||ddui)?"capitalized":"lowercase").replaceAll('"__RIMEWEAVE_MOD_ID__"',JSON.stringify(c.id)).replace("__RIMEWEAVE_ENCHANT_PLANS__",JSON.stringify(enchantmentPlans(c,content))).replace("__RIMEWEAVE_WEAR_PLANS__",JSON.stringify(bedrockWearPlans(c,behaviorContent))).replace("__RIMEWEAVE_PROJECTILE_PLANS__",JSON.stringify(bedrockProjectilePlans(c,behaviorContent))).replace("__RIMEWEAVE_STORAGE_PLANS__",JSON.stringify(plans)).replace("__RIMEWEAVE_ITEM_NAMES__",() => JSON.stringify(itemNames)).replace("__RIMEWEAVE_STORAGE_ICONS__",JSON.stringify(legacyStorageIcons(c,behaviorContent))).replace("__RIMEWEAVE_STORAGE_INSTALL__",nativeBlockEntities(c)?"installNativeStorage":"installStorage").replace("__RIMEWEAVE_STORAGE_IMPORT__",storageImports).replace("__RIMEWEAVE_DDUI__",ddui?"DDUI":"undefined").replace("__RIMEWEAVE_STORAGE_FORM__",forms?"ActionFormData":"undefined"),
            loader: "js",
            resolveDir: c.root,
          }));
        },
      },
    ],
  });
  const version = c.version.split(".").map(Number);
  const serverVersion = bedrockServerVersion(c, ddui, content.rendering);
  // Per-viewer property overrides first shipped in @minecraft/server 1.19.
  const [,minor,patch]=bedrockEngine(c);
  const viewerProperties=(minor>21||minor===21&&patch>=120)&&entities.some(e=>e.client?.properties?.length);
  const part = (key: string) => ({ uuid: uuid("rimeweave:bedrock:" + c.id + ":" + key), version });
  const manifest = {
    format_version: 2,
    header: {
      ...part("header"),
      name: c.name,
      description: c.name,
      min_engine_version: bedrockEngine(c),
    },
    modules: [
      { ...part("data"), type: "data" },
      { ...part("script"), type: "script", language: "javascript", entry: "scripts/main.js" },
    ],
    dependencies: [
      { module_name: "@minecraft/server", version:
        (worldViews || viewerProperties || entities.some(e => e.rideable?.control === false)) && serverVersion.startsWith("1.")
          ? "1.19.0" : serverVersion },
      ...behaviorPackDependencies(c),
    ],
  };
  if(choices)manifest.dependencies.push({module_name:"@minecraft/server-ui",version:serverVersion.startsWith("1.")?"1.2.0":"2.0.0"});
  const prefix = c.id + "_BP/";
  const viewFiles:Files={};
  if(worldViews)emitWorldView(c.id,viewFiles);
  return {
    ...surfaces?.files,
    ...viewFiles,
    [prefix + "manifest.json"]: JSON.stringify(manifest, null, 2),
    [prefix + "scripts/main.js"]: result.outputFiles.find((f) => f.path.endsWith("main.js"))!.text,
    [prefix + "scripts/main.js.map"]: result.outputFiles.find((f) =>
      f.path.endsWith("main.js.map"),
    )!.text,
  };
}
