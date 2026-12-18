import { vec } from "./game.mts";
import type { DataStore, DataValue, Dimension, DimensionId, EntityAccess, EntityQuery, Inventory, InventoryStack, InventoryItemSnapshot, Vector3, WorldBlock } from "./game.mts";
import type { Entity, Player } from "./runtime.d.mts";

type Identity = { id: string; typeId: string; name?: string };
type Snapshot = { position: Vector3; velocity: Vector3; viewDirection: Vector3; dimension: DimensionId; alive: boolean; health?: number; maxHealth?: number; inventorySize?: number };
type NativeBlockHit = { position: Vector3; distance: number; block: WorldBlock };
type NativeEntityHit = { position: Vector3; distance: number; entity: Identity };
type Arguments = Record<string, unknown>;

/** Shared handles; the host resolves the identity in the current game on every access. */
export function createGameAccess(invoke: (operation: string, args: Arguments) => unknown,
  base: (identity: Identity) => Pick<Entity, "id" | "typeId" | "state" | "triggerEvent"> & Partial<Pick<Player, "name" | "sendMessage" | "runCommand">>) {
  const call = <T,>(operation: string, args: Arguments = {}) => invoke(operation, args) as T;
  function point(value: Vector3) {
    if (![value.x,value.y,value.z].every(Number.isFinite)) throw Error("Expected finite coordinates");
    return { x:value.x,y:value.y,z:value.z };
  }
  function positive(value: number) {
    if (!Number.isFinite(value) || value < 0) throw Error("Expected a nonnegative finite number");
    return value;
  }
  function identifier(value: string) {
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value)) throw Error("Expected a namespaced identifier: " + value);
    return value;
  }
  function data(id?: string): DataStore {
    function key(key: string) {
      if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(key)) throw Error("Invalid data key: " + key);
      return key;
    }
    return {
      get<T extends DataValue>(name: string) { const value=call<string | null>("data.get",{id,key:key(name)}); return value == null ? undefined : JSON.parse(value) as T; },
      set(name,value) {
        const encoded=JSON.stringify(value,(_key,item)=>{
          if (typeof item === "number" && !Number.isFinite(item)) throw Error("Data numbers must be finite");
          if (typeof item === "undefined" || typeof item === "function" || typeof item === "symbol") throw Error("Data must be JSON serializable");
          return item;
        });
        // Keep values within the common Bedrock dynamic property limit.
        if (encoded.length>8000) throw Error("Data value exceeds 8000 UTF-16 code units");
        call("data.set",{id,key:key(name),value:encoded});
      },
      delete(name) { call("data.set",{id,key:key(name),value:null}); },
    };
  }
  type InventoryLocation = {id:string}|{dimension:DimensionId;position:Vector3};
  const inventoryLocations=new WeakMap<Inventory,InventoryLocation>();
  function inventory(location: InventoryLocation, size: number): Inventory {
    function index(slot: number) {
      if (!Number.isInteger(slot)||slot<0||slot>=size) throw RangeError("Invalid inventory slot");
      return slot;
    }
    function stack(value: InventoryStack) {
      if (!Number.isInteger(value.count)||value.count<1||value.count>64) throw RangeError("Invalid stack count");
      return {typeId:identifier(value.typeId),count:value.count};
    }
    const handle:Inventory={
      size,
      get(slot) { return call<InventoryItemSnapshot | null>("inventory.get",{...location,slot:index(slot)}) ?? undefined; },
      set(slot,value) { call("inventory.set",{...location,slot:index(slot),stack:value?stack(value):null}); },
      add(value) { return call<number>("inventory.add",{...location,stack:stack(value)}); },
      transferTo(slot,target){const destination=inventoryLocations.get(target);if(!destination)throw Error("Expected an inventory from this runtime");if(JSON.stringify(destination)===JSON.stringify(location))return 0;return call<number>("inventory.transfer",{...location,slot:index(slot),target:destination});},
    };
    inventoryLocations.set(handle,location);return handle;
  }
  function entity(identity: Identity): Entity {
    const {id}=identity;
    const snapshot=()=>call<Snapshot>("entity.snapshot",{id});
    const access: EntityAccess = {
      get position() { return snapshot().position; },
      get dimension() { return dimension(snapshot().dimension); },
      get velocity() { return snapshot().velocity; },
      set velocity(value) { call("entity.velocity",{id,value:point(value)}); },
      get viewDirection() { return snapshot().viewDirection; },
      get isAlive() { return snapshot().alive; },
      get health() { return snapshot().health ?? undefined; },
      set health(value) { if(value===undefined)throw Error("Health must be a number");call("entity.health",{id,value:positive(value)}); },
      get maxHealth() { return snapshot().maxHealth ?? undefined; },
      data:data(id),
      get inventory() { const size=snapshot().inventorySize;return size == null ? undefined : inventory({id},size); },
      teleport(location) { call("entity.teleport",{id,location:{...point(location),dimension:location.dimension}}); },
      applyImpulse(impulse) { call("entity.impulse",{id,value:point(impulse)}); },
      damage(amount,options={}) { return call<boolean>("entity.damage",{id,amount:positive(amount),source:options.source?.id,cause:options.cause??"generic",damageType:options.damageType?identifier(options.damageType):undefined}); },
      addEffect(typeId,options) {
        if (!Number.isInteger(options.duration)||options.duration<1||!Number.isInteger(options.amplifier??0)||(options.amplifier??0)<0||(options.amplifier??0)>255)throw Error("Invalid effect options");
        call("entity.addEffect",{id,typeId:identifier(typeId),...options});
      },
      removeEffect(typeId) { call("entity.removeEffect",{id,typeId:identifier(typeId)}); },
      remove() { call("entity.remove",{id}); },
    };
    return Object.defineProperties(base(identity),Object.getOwnPropertyDescriptors(access)) as Entity;
  }
  const dimensions = new Map<DimensionId, Dimension>();
  function dimension(id: DimensionId): Dimension {
    if (!["overworld","nether","end"].includes(id)) throw Error("Unsupported dimension: "+id);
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
      spawnEntity(typeId,position) { return entity(call<Identity>("dimension.spawn",{dimension:id,typeId:identifier(typeId),position:point(position)})); },
      getInventory(position){const location={dimension:id,position:{x:Math.floor(point(position).x),y:Math.floor(position.y),z:Math.floor(position.z)}};const size=call<number|null>("inventory.size",location);return size==null?undefined:inventory(location,size);},
      getBlock(position) { return call<WorldBlock | null>("dimension.block",{dimension:id,position:point(position)})??undefined; },
      setBlock(position,typeId,states) { call("dimension.setBlock",{dimension:id,position:point(position),typeId:identifier(typeId),states}); },
      raycastBlock(origin,direction,distance) { return call<NativeBlockHit | null>("dimension.raycastBlock",ray(origin,direction,distance))??undefined; },
      raycastEntities(origin,direction,distance) { return call<NativeEntityHit[]>("dimension.raycastEntities",ray(origin,direction,distance)).map(hit=>({...hit,entity:entity(hit.entity)})).sort((a,b)=>a.distance-b.distance); },
    };
    dimensions.set(id,value);return value;
  }
  return { entity, dimension, data:data(), getEntity(id:string) {const identity=call<Identity | null>("entity.find",{id});return identity?entity(identity):undefined;} };
}
