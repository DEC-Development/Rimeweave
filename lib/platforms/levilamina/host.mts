import type { Config } from "../../project/types.mts";

/** LegacyScriptEngine's Node.js engine provides mc, ll and KVDatabase in the BDS process. */
export function leviHost(c: Config) {
  return `
const namespace=${JSON.stringify(c.id)};
const dimensions=["overworld","nether","end"];
const dim=id=>{const n=dimensions.indexOf(id);if(n<0)throw Error("Unknown dimension "+id);return n;};
const point=p=>({x:p.x,y:p.y,z:p.z});
const actor=e=>e.toEntity?.()??e;
const identity=e=>({id:String(e.uniqueId),typeId:e.type??"minecraft:player",...(e.name&&{name:e.name})});
const player=e=>({id:String(e.uniqueId),name:e.name});
const all=()=>[...new Map([...mc.getAllEntities(),...mc.getOnlinePlayers()].map(e=>[String(e.uniqueId),e])).values()];
function find(id){
  const player=mc.getPlayer(id);
  if(player&&String(player.uniqueId)===id)return player;
  const number=Number(id);
  // LSE 0.16 accepts a Number for entity lookup, but IDs are native int64.
  if(Number.isSafeInteger(number)){const entity=mc.getEntity(number);if(entity&&String(entity.uniqueId)===id)return entity;}
  return mc.getAllEntities().find(e=>String(e.uniqueId)===id);
}
const requireEntity=id=>{const e=find(id);if(!e)throw Error("Entity no longer loaded: "+id);return e;};
const blockSnapshot=b=>({typeId:b.type,dimensionId:dimensions[b.pos.dimid],...point(b.pos)});
const stack=i=>i&&!i.isNull()?{typeId:i.type,count:i.count,...(i.isDamageableItem&&{durability:{max:i.maxDamage,remaining:i.maxDamage-i.damage}})}:null;
const held=(id,hand)=>{const p=requireEntity(id);return hand==="offhand"?p.getOffHand():p.getHand();};
const unsupported=op=>{throw Error("LeviLamina native operation unavailable: "+op);};
let db, tick=0, nextHandle=0;
const database=()=>db??(db=new KVDatabase("plugins/"+namespace+"/data"));
const dataKey=a=>JSON.stringify([a.id??"world",a.key]);
const pos=(d,p)=>new FloatPos(p.x,p.y,p.z,dim(d));
const block=(d,p)=>mc.getBlock(Math.floor(p.x),Math.floor(p.y),Math.floor(p.z),dim(d));
function inventory(a){
  if(a.id)return requireEntity(a.id).getInventory?.();
  const b=block(a.dimension,a.position);return b?.hasContainer()?b.getContainer():null;
}
function contents(container,type){return container.getAllItems().reduce((n,item)=>n+(item.type===type?item.count:0),0);}
function operation(op,a){
  const access=()=>requireEntity(a.id);
  switch(op){
    case "data.get":return database().get(dataKey(a));
    case "data.set":{const ok=a.value===null?database().delete(dataKey(a)):database().set(dataKey(a),a.value);if(a.value!==null&&!ok)throw Error("Cannot write persistent data");return null;}
    case "status.tick":return tick;
    case "entity.find":{const e=find(a.id);return e?identity(e):null;}
    case "entity.snapshot":{
      const e=actor(access()),p=e.feetPos;
      return {position:point(p),dimension:dimensions[p.dimid],alive:e.health>0,health:e.health,maxHealth:e.maxHealth,
        velocity:point(e.posDelta),
        get viewDirection(){const r=e.direction;if(!r)return undefined;const yaw=r.yaw*Math.PI/180,pitch=r.pitch*Math.PI/180;return {x:-Math.sin(yaw)*Math.cos(pitch),y:-Math.sin(pitch),z:Math.cos(yaw)*Math.cos(pitch)};},
        inventorySize:access().getInventory?.()?.size};
    }
    case "entity.rotation.get":{const r=access().direction;return {pitch:r.pitch,yaw:r.yaw};}
    case "entity.eye":return point(actor(access()).pos);
    case "entity.rotation.set":{const e=actor(access());return e.teleport(e.feetPos,new DirectionAngle(a.pitch,a.yaw));}
    case "entity.velocity":return actor(access()).setPosDelta(a.value.x,a.value.y,a.value.z);
    case "entity.impulse":{const e=actor(access()),v=e.posDelta;return e.setPosDelta(v.x+a.value.x,v.y+a.value.y,v.z+a.value.z);}
    case "entity.tags":return access().getAllTags();
    case "entity.tag.add":return access().addTag(a.tag);
    case "entity.tag.remove":return access().removeTag(a.tag);
    case "entity.teleport":return actor(access()).teleport(pos(a.location.dimension,a.location));
    case "entity.health":return access().setHealth(a.value);
    case "entity.remove":{const e=access();if(e.toEntity)throw Error("Cannot remove a player");return e.remove();}
    case "dimension.entities":return all().filter(e=>{
      const p=e.feetPos;if(dim(a.dimension)!==p.dimid||a.typeId&&identity(e).typeId!==a.typeId)return false;
      return a.radius===undefined||Math.hypot(p.x-a.location.x,p.y-a.location.y,p.z-a.location.z)<=a.radius;
    }).map(identity);
    case "dimension.spawn":{const e=mc.spawnMob(a.typeId,pos(a.dimension,a.position));if(!e)throw Error("Cannot spawn "+a.typeId);return identity(e);}
    case "dimension.block":{const b=block(a.dimension,a.position);return b?{typeId:b.type,position:point(b.pos),states:b.getBlockState()}:null;}
    case "dimension.setBlock":{
      if(a.states&&Object.keys(a.states).length)unsupported(op+" with states");
      const p=a.position;if(!mc.setBlock(Math.floor(p.x),Math.floor(p.y),Math.floor(p.z),dim(a.dimension),a.typeId,0))throw Error("Cannot set block");return null;
    }
    case "inventory.size":return inventory(a)?.size??null;
    case "inventory.get":return stack(inventory(a).getItem(a.slot));
    case "inventory.set":{
      const c=inventory(a);if(!c)throw Error("Inventory no longer loaded");
      if(a.stack){const value=mc.newItem(a.stack.typeId,a.stack.count);if(!value||value.isNull()||!c.setItem(a.slot,value))throw Error("Cannot set inventory slot");}
      else {const item=c.getItem(a.slot);if(item&&!item.isNull())c.removeItem(a.slot,item.count);}
      if(a.id)access().refreshItems?.();return null;
    }
    case "inventory.has":return contents(inventory(a),a.stack.typeId)>=a.stack.count;
    case "inventory.add":{
      const c=inventory(a),value=mc.newItem(a.stack.typeId,a.stack.count);if(!value||value.isNull())throw Error("Unknown item "+a.stack.typeId);
      const before=contents(c,a.stack.typeId);c.addItem(value);if(a.id)access().refreshItems?.();return a.stack.count-(contents(c,a.stack.typeId)-before);
    }
    case "player.equipment.get":{
      const p=access();if(a.slot==="mainhand"||a.slot==="offhand")return stack(held(a.id,a.slot));
      const index=["head","chest","legs","feet"].indexOf(a.slot);return stack(p.getArmor().getItem(index));
    }
    case "player.actionBar":return access().setTitle(a.text,4);
    case "player.title":{const p=access();p.setTitle(a.subtitle,3);return p.setTitle(a.text,2,a.fadeInTicks,a.stayTicks,a.fadeOutTicks);}
    case "player.movement":{const p=access();return {sneaking:p.isSneaking,sprinting:p.isSprinting(),swimming:Boolean(p.quickEvalMolangScript("query.is_swimming")),onGround:p.isOnGround};}
    case "player.mode.get":return ({0:"survival",1:"creative",2:"adventure",6:"spectator"})[access().gameMode];
    case "player.mode.set":return access().setGameMode(({survival:0,creative:1,adventure:2,spectator:6})[a.mode]);
    case "player.experience":{const p=access();return {level:p.getLevel(),points:p.getCurrentExperience(),nextLevelPoints:p.getXpNeededForNextLevel()};}
    case "player.experience.add":return a.amount>=0?access().addExperience(a.amount):access().reduceExperience(-a.amount);
    case "player.levels.add":return a.amount>=0?access().addLevel(a.amount):access().reduceLevel(-a.amount);
    case "attribute.get":{if(a.attribute!=="maxHealth")return null;const value=access().maxHealth;return {base:value,value,writable:false};}
    default:return unsupported(op);
  }
}
const watches=new Set(),timers=new Map(),nativeSources=new Map(),registered=new Set();
function dispatch(name,data){return watches.has(name)&&globalThis.__rimeweaveDispatch?.(name,JSON.stringify(data))===true;}
function listen(name,event,snapshot){
  nativeSources.set(name,()=>mc.listen(event,(...args)=>{if(watches.has(name)&&dispatch(name,snapshot(...args)))return false;}));
}
listen("player.join","onJoin",p=>({player:player(p)}));
listen("player.leave","onLeft",p=>({player:player(p)}));
listen("block.break.before","onDestroyBlock",(p,b)=>({player:player(p),block:blockSnapshot(b)}));
listen("block.place.after","afterPlaceBlock",(p,b)=>({player:player(p),block:blockSnapshot(b)}));
listen("block.interact.before","onUseItemOn",(p,i,b)=>({player:player(p),block:blockSnapshot(b)}));
listen("item.use.before","onUseItem",(p,i)=>({player:player(p),item:stack(i)}));
listen("entity.hurt.before","onMobHurt",(e,s,amount,cause)=>({entity:identity(e),source:s?identity(s):undefined,amount,cause:String(cause)}));
listen("entity.death","onMobDie",(e,s,cause)=>({entity:identity(e),source:s?identity(s):undefined,cause:String(cause)}));
const supported=new Set(["system.tick","player.join","player.leave","block.break.before","block.place.after","block.interact.before","item.use.before","entity.hurt.before","entity.death"]);
mc.listen("onTick",()=>{
  ++tick;dispatch("system.tick",{tick});
  for(const [handle,timer] of [...timers])if(timers.has(handle)&&tick>=timer.next){timer.next=tick+timer.interval;timer.callback();}
});
const system={
  runInterval(callback,interval){if(!Number.isInteger(interval)||interval<1)throw Error("Invalid tick interval");const handle=++nextHandle;timers.set(handle,{callback,interval,next:tick+interval});return handle;},
  clearRun(handle){timers.delete(handle);}
};
const world={
  getPlayers(){return mc.getOnlinePlayers().map(identity);},
  sendMessage(text){for(const p of mc.getOnlinePlayers())p.tell(text);},
  getEntities(type){return all().map(identity).filter(e=>e.typeId===type);},
  spawnEntity(type,where){return operation("dimension.spawn",{typeId:type,dimension:where.dimension,position:where});},
  spawnParticle(id,where,variables){if(Object.keys(variables).length)unsupported("particle variables");if(!mc.spawnParticle(pos(where.dimension,where),id))throw Error("Cannot spawn particle "+id);},
  __game(op,json){return JSON.stringify(operation(op,JSON.parse(json))??null);},
  __entityHandle(id,typeId,name){return {id,typeId,name,get state(){return undefined;},triggerEvent(){unsupported("entity event");},sendMessage(text){requireEntity(id).tell(text);},runCommand(cmd){const p=requireEntity(id);if(!p.runcmd(cmd))throw Error("Command failed: "+cmd);}};},
  __held(id,hand){return JSON.stringify(stack(held(id,hand)));},
  __changeHeld(){return unsupported("durability change");},
  __hud(){unsupported("custom HUD");},
  __watchEntityEvents(type,enabled){if(enabled)unsupported("entity controller events");},
  __entityEvents(){return [];},
  __watchContentEvents(enabled){if(enabled)unsupported("native content callbacks");},
  __contentEvents(){return [];},
  __equipment(){return [];}
};
globalThis.__rimeweaveNative={world,system,events:{supports:name=>supported.has(name),watch(name,enabled){if(!enabled){watches.delete(name);return;}if(nativeSources.has(name)&&!registered.has(name)){if(!nativeSources.get(name)())throw Error("Cannot register native event "+name);registered.add(name);}watches.add(name);}}};
ll.onUnload(()=>{try{globalThis.__rimeweaveDispose?.();}finally{timers.clear();watches.clear();db?.close();}});
`;
}
