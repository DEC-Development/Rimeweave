import { lootTableId } from "./loot.mts";
import { bindRenderHost } from "./render/host.mts";
import { entityVisuals } from "./visual-property.mts";
import { currentModel } from "./entity-model.mts";
import { actionControl } from "./entity-action-runtime.mts";
import { createScriptRuntime } from "./script-runtime.mts";
import { captureMotion, restoreMotion } from "./spatial.mts";
import { createDataStore } from "./data-store.mts";
export { action } from "./script.mts";
import { vec, canonicalDimension } from "./game.mts";
import type { DataStore, DataValue, Dimension, DimensionId, EntityAccess, EntityQuery, Inventory, StackInput, InventoryItemSnapshot, Rotation, Vector3, WorldBlock } from "./game.mts";
import type { PlayerAccess, PlayerEquipmentSlot, GameMode, PlayerMovement, PlayerExperience } from "./player.mts";
import type { ItemSnapshot } from "./item.mts";
import type { Entity, Player } from "./runtime.d.mts";

declare const __RW_PLAYER_SCALE__: boolean;
declare const __RIMEWEAVE_BEDROCK__: boolean;
declare const __RIMEWEAVE_FABRIC__: boolean;

type Identity = { id: string; typeId: string; name?: string };
type Snapshot = { position: Vector3; velocity: Vector3; viewDirection: Vector3; dimension: DimensionId; alive: boolean; health?: number; maxHealth?: number; inventorySize?: number };
type NativeBlockHit = { position: Vector3; distance: number; block: WorldBlock };
type NativeEntityHit = { position: Vector3; distance: number; entity: Identity };
type Arguments = Record<string, unknown>;

/** Shared handles; the host resolves the identity in the current game on every access. */
export function createGameAccess(invoke: (operation: string, args: Arguments) => unknown,
  base: (identity: Identity) => Pick<Entity, "id" | "typeId" | "state" | "triggerEvent"> & Partial<Pick<Player, "name" | "sendMessage" | "runCommand">>, namespace?: string, supportsFog = false) {
  const call = <T,>(operation: string, args: Arguments = {}) => invoke(operation, args) as T;
  function point(value: Vector3) {
    if (![value.x,value.y,value.z].every(Number.isFinite)) throw Error("Expected finite coordinates");
    return { x:value.x,y:value.y,z:value.z };
  }
  function positive(value: number) {
    if (!Number.isFinite(value) || value < 0) throw Error("Expected a nonnegative finite number");
    return value;
  }
  function identifier(resource: string | { readonly id: string } | { readonly typeId: string }) {
    if (typeof resource !== "string" && "typeId" in resource) resource = resource.typeId;
    if (typeof resource !== "string" && !namespace) throw Error("Missing project namespace");
    const value = typeof resource === "string" ? resource
      : resource.id.includes(":") ? resource.id : namespace + ":" + resource.id;
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value)) throw Error("Expected a namespaced identifier: " + value);
    return value;
  }
  function matchesType(actual: string | { readonly typeId: string } | undefined, expected: string | { readonly id: string }) {
    return (typeof actual === "string" ? actual : actual?.typeId) === identifier(expected);
  }
  function matchesTypePrefix(actual: { readonly typeId: string } | undefined, prefix: string) {
    return namespace !== undefined && actual?.typeId.startsWith(namespace + ":" + prefix) === true;
  }
  function isLocalType(typeId: string) {
    return namespace !== undefined && typeId.startsWith(namespace + ":");
  }
  function data(id?: string, block?: {dimension:DimensionId;position:Vector3;typeId:string}, item?: Arguments): DataStore {
    const operation=item?"itemData":block?"blockData":"data",owner=item??block??{id};
    return createDataStore({
      get: key => call<string | null>(operation+".get",{...owner,key}),
      set: (key,value) => { call(operation+".set",{...owner,key,value}); },
    });
  }
  function integral(value: number, min: number, max: number, label: string) {
    if (!Number.isInteger(value) || value < min || value > max) throw RangeError("Invalid " + label);
    return value;
  }
  function equipmentSlot(slot: PlayerEquipmentSlot) {
    if (!["mainhand", "offhand", "head", "chest", "legs", "feet"].includes(slot))
      throw Error("Unknown equipment slot: " + slot);
    return slot;
  }
  function stack(value: StackInput) {
    return {typeId:identifier("item" in value ? value.item : value.typeId),count:integral(value.count, 1, 64, "stack count")};
  }
  function snapshotScale(id:string) {
    const supported = (typeof __RIMEWEAVE_FABRIC__ !== "undefined" && __RIMEWEAVE_FABRIC__) ||
      (typeof __RIMEWEAVE_BEDROCK__ !== "undefined" && __RIMEWEAVE_BEDROCK__);
    return supported ? call<number>("player.scale.get", {id}) : undefined;
  }
  function playerAccess(id: string): PlayerAccess {
    return {
      reduceCooldown(category,ticks) {
        call("player.cooldown.reduce",{id,category,ticks:integral(ticks,1,2147483647,"cooldown ticks")});
      },
      giveLoot(table) {
        const tableId = table?.id;
        if (!Array.isArray(table?.pools) || typeof tableId !== "string" || !lootTableId.test(tableId)) throw Error("Invalid loot table ID");
        call("player.loot", { id, tableId });
      },
      equipment: {
        damage(slot,amount){return call<boolean>("player.equipment.damage",{id,slot:equipmentSlot(slot),amount:integral(amount,1,65535,"damage")});},
        get(slot) { return call<ItemSnapshot | null>("player.equipment.get", {id, slot:equipmentSlot(slot)}) ?? undefined; },
        set(slot,value) { return call<boolean>("player.equipment.set", {id, slot:equipmentSlot(slot), stack:value?stack(value):null}); },
        swap(slot,inventorySlot) { return call<boolean>("player.equipment.swap", {id,slot:equipmentSlot(slot),index:integral(inventorySlot,0,35,"inventory slot")}); },
      },
      get selectedSlot() { return call<number>("player.selected.get",{id}); },
      set selectedSlot(value) { call("player.selected.set",{id,value:integral(value,0,8,"hotbar slot")}); },
      get gameMode() { return call<GameMode>("player.mode.get",{id}); },
      set gameMode(mode) {
        if(!["survival","creative","adventure","spectator"].includes(mode))throw Error("Unknown game mode: "+mode);
        call("player.mode.set",{id,mode});
      },
      get scale() { return snapshotScale(id); },
      get movement() { return call<PlayerMovement>("player.movement",{id}); },
      get experience() { return call<PlayerExperience>("player.experience",{id}); },
      addExperience(points) { call("player.experience.add",{id,amount:integral(points,-2147483647,2147483647,"experience amount")}); },
      addLevels(levels) { call("player.levels.add",{id,amount:integral(levels,-1000000,1000000,"level amount")}); },
      playAnimation(animation) {
        if(!/^[a-z][a-z0-9_]*$/.test(animation.id))throw Error("Invalid player animation ID");
        call("player.animation.play",{id,name:animation.id,repeat:animation.clip.repeat});
      },
      stopAnimation() {call("player.animation.stop",{id});},
      ...(supportsFog ? {
        setFog(layer: string, fog?: string | { readonly id: string }) {
          if (!/^[a-z][a-z0-9_]*$/.test(layer)) throw Error("Invalid fog layer: " + layer);
          call("player.fog.set", { id, layer, fogId: fog === undefined ? undefined : identifier(fog) });
        },
      } : {}),
      actionBar(text) { call("player.actionBar",{id,text}); },
      title(text,{subtitle="",fadeInTicks=10,stayTicks=70,fadeOutTicks=20}={}) {
        const ticks=(value:number)=>integral(value,0,2147483647,"title duration");
        call("player.title",{id,text,subtitle,fadeInTicks:ticks(fadeInTicks),stayTicks:ticks(stayTicks),fadeOutTicks:ticks(fadeOutTicks)});
      },
    };
  }
  type InventoryLocation = {id:string}|{dimension:DimensionId;position:Vector3};
  const inventoryLocations=new WeakMap<Inventory,InventoryLocation>();
  function inventory(location: InventoryLocation, size: number): Inventory {
    function index(slot: number) {
      if (!Number.isInteger(slot)||slot<0||slot>=size) throw RangeError("Invalid inventory slot");
      return slot;
    }
    const handle:Inventory={
      size,
      get(slot) { return call<InventoryItemSnapshot | null>("inventory.get",{...location,slot:index(slot)}) ?? undefined; },
      set(slot,value) { call("inventory.set",{...location,slot:index(slot),stack:value?stack(value):null}); },
      add(value,count=1) { return call<number>("inventory.add",{...location,stack:stack(typeof value === "string" || "id" in value ? { typeId: identifier(value), count } : value)}); },
      has(typeId,count=1) { return call<boolean>("inventory.has",{...location,stack:stack({typeId:identifier(typeId),count})}); },
      take(typeId,count=1) { return call<boolean>("inventory.take",{...location,stack:stack({typeId:identifier(typeId),count})}); },
      exchange(changes) {
        if (!changes.length) throw Error("Expected at least one inventory change");
        const seen = new Set<number>();
        const edits = changes.map(({slot, consume, count = 1, result}) => {
          if (seen.has(slot)) throw Error("Duplicate exchange slot: " + slot);
          seen.add(slot);
          return {slot:index(slot), input:stack({typeId:identifier(consume), count}), result:result ? stack(result) : null};
        });
        return call<boolean>("inventory.exchange", {...location, edits});
      },
      transferTo(slot,target){const destination=inventoryLocations.get(target);if(!destination)throw Error("Expected an inventory from this runtime");if(JSON.stringify(destination)===JSON.stringify(location))return 0;return call<number>("inventory.transfer",{...location,slot:index(slot),target:destination});},
    };
    inventoryLocations.set(handle,location);return handle;
  }
  const scripts = createScriptRuntime(invoke, entity, args => data(undefined, undefined, args));
  const renderContext = { get clock() { return scripts.clock; }, getPlayer };
  function entity(identity: Identity): Entity {
    const {id}=identity;
    const native=base(identity);
    const snapshot=()=>call<Snapshot>("entity.snapshot",{id});
    const fabric = typeof __RIMEWEAVE_FABRIC__ !== "undefined" && __RIMEWEAVE_FABRIC__;
    const bedrock = typeof __RIMEWEAVE_BEDROCK__ !== "undefined" && __RIMEWEAVE_BEDROCK__;
    const playerScale = bedrock && identity.typeId === "minecraft:player" &&
      typeof __RW_PLAYER_SCALE__ !== "undefined" && __RW_PLAYER_SCALE__;
    const access: EntityAccess = {
      ...(fabric || playerScale ? {
        setScaleFactor(factor: number) {
          if (!(factor >= 0.0625 && factor <= 16)) throw RangeError("Invalid scale factor");
          call("entity.scale.set", {id,factor});
        },
      } : {}),
      ...(fabric || bedrock ? {
        getBody() { return call<ReturnType<NonNullable<EntityAccess["getBody"]>>>("entity.body",{id}); },
        findFreePosition(target: Vector3, min: Vector3, max: Vector3, sizeRatio = 1) {
          if (!Number.isFinite(sizeRatio) || sizeRatio<=0) throw RangeError("Invalid size ratio");
          return call<Vector3 | null>("entity.findFreePosition", {id,target:point(target),min:point(min),max:point(max),sizeRatio}) ?? undefined;
        },
      } : {}),
      get visuals() { return entityVisuals(native, invoke); },
      get model() {
        return currentModel(native, () => call<{position: Vector3; yaw: number; age?: number}>("entity.pose", {id}));
      },
      motion: {
        pose: () => call<{ position: Vector3; yaw: number; onGround?: boolean }>("entity.pose",{id}),
        capture: () => captureMotion(access),
        restore: snapshot => restoreMotion(access, snapshot),
      },
      get rotation() { const value=call<Rotation>("entity.rotation.get",{id});return {pitch:value.pitch,yaw:(value.yaw%360+360)%360}; },
      set rotation(value) {
        if(!Number.isFinite(value.pitch)||Math.abs(value.pitch)>90||!Number.isFinite(value.yaw))throw RangeError("Invalid rotation");
        call("entity.rotation.set",{id,pitch:value.pitch,yaw:(value.yaw%360+360)%360});
      },
      lookAt(target) {
        const direction=vec.subtract(point(target),call<Vector3>("entity.eye",{id}));
        if(!vec.length(direction))return;
        access.rotation={yaw:Math.atan2(-direction.x,direction.z)*180/Math.PI,pitch:-Math.atan2(direction.y,Math.hypot(direction.x,direction.z))*180/Math.PI};
      },
      get tags() { return call<string[]>("entity.tags",{id}); },
      addTag(tag) { if(!tag||tag.length>100||/\s/.test(tag))throw Error("Invalid entity tag");return call<boolean>("entity.tag.add",{id,tag}); },
      removeTag(tag) { return call<boolean>("entity.tag.remove",{id,tag}); },
      get position() { return snapshot().position; },
      get dimension() { return dimension(snapshot().dimension); },
      get velocity() { return snapshot().velocity; },
      set velocity(value) { call("entity.velocity",{id,value:point(value)}); },
      get eyePosition() { return call<Vector3>("entity.eye",{id}); },
      get viewDirection() { return snapshot().viewDirection; },
      get isAlive() {
        // A handle can outlive its entity. Only the identity lookup accepts an unloaded ID.
        return findIdentity(id)?.typeId === identity.typeId && snapshot().alive;
      },
      setState(state){if(!/^[a-z][a-z0-9_]{0,31}$/.test(state))throw Error("Invalid entity state: "+state);native.triggerEvent("rw_set_state_"+state);},
      get passengers(){return call<Identity[]>("entity.passengers",{id}).map(entity);},
      equip(slot, value) {
        return call<boolean>("entity.equip", { id, slot: equipmentSlot(slot), stack: stack(value) });
      },
      explode({ power, fire = false, breaksBlocks = true, mobGriefing = false }) {
        if (!Number.isFinite(power) || power < 0 || power > 128) throw Error("Invalid explosion power");
        call("entity.explode", { id, power, fire, breaksBlocks, mobGriefing });
      },
      get attackTarget() {
        const target = call<Identity | null>("entity.target", { id });
        return target ? entity(target) : undefined;
      },
      get isHostile() { return call<boolean>("entity.hostile", { id }); },
      get vehicle(){const value=call<Identity|null>("entity.vehicle",{id});return value?entity(value):undefined;},
      ride(vehicle){return call<boolean>("entity.ride",{id,vehicle:vehicle.id});},
      dismount(){call("entity.dismount",{id});},
      get health() { return snapshot().health ?? undefined; },
      set health(value) { if(value===undefined)throw Error("Health must be a number");call("entity.health",{id,value:positive(value)}); },
      get maxHealth() { return snapshot().maxHealth ?? undefined; },
      setBaseMaxHealth(value) {
        if (!Number.isFinite(value) || value < 1 || value > 1024) throw Error("Invalid base health");
        return call<boolean>("entity.baseMaxHealth",{id,value});
      },
      data:data(id),
      get inventory() { const size=snapshot().inventorySize;return size == null ? undefined : inventory({id},size); },
      teleport(location,rotation) {
        if(rotation && ("relativeYaw" in rotation ? !Number.isFinite(rotation.relativeYaw)||!Number.isFinite(rotation.relativePitch??0) :
          !Number.isFinite(rotation.pitch)||Math.abs(rotation.pitch)>90||!Number.isFinite(rotation.yaw)))throw RangeError("Invalid rotation");
        call("entity.teleport",{id,location:{...point(location),dimension:location.dimension},...(rotation?{rotation}:{})});
      },
      applyImpulse(impulse) { call("entity.impulse",{id,value:point(impulse)}); },
      damage(amount,options={}) { return call<boolean>("entity.damage",{id,amount:positive(amount),source:options.source?.id,cause:options.cause??"generic",damageType:options.damageType?identifier(options.damageType):undefined}); },
      addEffect(typeId,options) {
        if (!Number.isInteger(options.duration)||options.duration<1||!Number.isInteger(options.amplifier??0)||(options.amplifier??0)<0||(options.amplifier??0)>255)throw Error("Invalid effect options");
        call("entity.addEffect",{id,typeId:identifier(typeId),...options});
      },
      removeEffect(typeId) { call("entity.removeEffect",{id,typeId:identifier(typeId)}); },
      remove() { call("entity.remove",{id}); },
    };
    if (identity.typeId === "minecraft:player") Object.defineProperties(native,Object.getOwnPropertyDescriptors(playerAccess(id)));
    Object.defineProperty(native, "actions", { get: () => actionControl(id,native as Entity) });
    const actor = scripts.actor(Object.defineProperties(native,Object.getOwnPropertyDescriptors(access)) as Entity);
    if (identity.typeId === "minecraft:player") bindRenderHost(actor,invoke,renderContext);
    return actor;
  }
  const dimensions = new Map<DimensionId, Dimension>();
  function dimension(id: DimensionId): Dimension {
    id=canonicalDimension(id);
    const existing=dimensions.get(id);if(existing)return existing;
    const ray=(origin:Vector3,direction:Vector3,distance:number)=>{
      const unit=vec.normalize(point(direction));if(!vec.length(unit))throw Error("Ray direction cannot be zero");
      return {dimension:id,origin:point(origin),direction:unit,distance:positive(distance)};
    };
    const value: Dimension={
      id,
      getEntities(query: EntityQuery = {}) {
        if (query.radius!==undefined && !query.location) throw Error("A radius requires a query location");
        const identities=call<Identity[]>("dimension.entities",{dimension:id,typeId:query.typeId?identifier(query.typeId):undefined,location:query.location?point(query.location):undefined,radius:query.radius===undefined?undefined:positive(query.radius)});
        const excluded=new Set(query.exclude?.map(value=>value.id));
        return identities.filter(value=>!excluded.has(value.id)).map(entity).filter(value=>query.predicate?.(value)??true);
      },
      setWeather(weather) {
        if (!["rain", "thunder", "clear"].includes(weather)) throw Error("Unknown weather");
        call("dimension.weather",{dimension:id,weather});
      },
      isRainingAt(position) { return call<boolean>("dimension.rainingAt",{dimension:id,position:point(position)}); },
      getTimeOfDay() { return call<number>("dimension.timeOfDay",{dimension:id}); },
      destroyBlock(position) { return call<boolean>("dimension.destroyBlock",{dimension:id,position:point(position)}); },
      spawnEntity(typeId,position,owner) { return entity(call<Identity>("dimension.spawn",{dimension:id,typeId:identifier(typeId),position:point(position),owner:owner?.id})); },
      playSound(sound, position, options = {}) {
        if (typeof sound !== "string" || !sound) throw Error("Expected a sound ID");
        const { volume = 1, pitch = 1 } = options;
        if (!Number.isFinite(volume) || volume < 0 || !Number.isFinite(pitch) || pitch <= 0)
          throw Error("Invalid sound volume or pitch");
        call("dimension.sound", { dimension: id, sound, position: point(position), volume, pitch });
      },
      getInventory(position){const location={dimension:id,position:{x:Math.floor(point(position).x),y:Math.floor(position.y),z:Math.floor(position.z)}};const size=call<number|null>("inventory.size",location);return size==null?undefined:inventory(location,size);},
      getBlockEntity(position){const location={dimension:id,position:point(position)};const typeId=call<string|null>("blockData.type",location);if(!typeId)return undefined;return {typeId,position:location.position,dimension:value,data:data(undefined,{...location,typeId}),get inventory(){return value.getInventory(location.position);}};},
      getRedstonePower(position){return call<number>("dimension.redstone",{dimension:id,position:point(position)});},
      getBlock(position) { return call<WorldBlock | null>("dimension.block",{dimension:id,position:point(position)})??undefined; },
      setBlock(position,typeId,states) { call("dimension.setBlock",{dimension:id,position:point(position),typeId:identifier(typeId),states}); },
      raycastBlock(origin,direction,distance) { return call<NativeBlockHit | null>("dimension.raycastBlock",ray(origin,direction,distance))??undefined; },
      raycastEntities(origin,direction,distance) { return call<NativeEntityHit[]>("dimension.raycastEntities",ray(origin,direction,distance)).map(hit=>({...hit,entity:entity(hit.entity)})).sort((a,b)=>a.distance-b.distance); },
    };
    bindRenderHost(value,invoke);
    dimensions.set(id,value);return value;
  }
  function findIdentity(id: string) { return call<Identity | null>("entity.find", { id }); }
  function getEntity(id: string) {
    const identity = findIdentity(id);
    return identity ? entity(identity) : undefined;
  }
  function getPlayer(id:string) {
    const value=getEntity(id);return value?.typeId==="minecraft:player"?value as Player:undefined;
  }
  return { scripts, entity, dimension, identifier, matchesType, matchesTypePrefix, isLocalType, data:data(), getEntity, getPlayer };
}
