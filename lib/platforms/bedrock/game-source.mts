import { bedrockStatusOperations } from "./status.mts";
/** Native Script API operations used by the shared SDK entity handles. */
export const bedrockGameSource = `
function nativeDimension(id){return nativeWorld.getDimension(id==='end'?'the_end':id);}
function dimensionId(value){return value.id.replace('minecraft:','').replace('the_end','end');}
function identity(value){return {id:value.id,typeId:value.typeId,...(value.typeId==='minecraft:player'?{name:value.name}:{})};}
function nativeEntity(id){const value=nativeWorld.getEntity(id);if(!value)throw Error('Entity no longer loaded: '+id);return value;}
function nativeInventory(value){const inventory=value.getComponent('minecraft:inventory')?.container;if(!inventory)throw Error('Entity has no inventory');return inventory;}
function nativeStack(stack){const value=new ItemStack(stack.typeId,stack.count);return value;}
function stackInfo(stack){return toolItemSnapshot(stack)??null;}
function inventoryAt(a){return a.id?nativeInventory(nativeEntity(a.id)):storageInventory(nativeDimension(a.dimension),a.position);}
function blockInfo(block){return block?{typeId:block.typeId,position:block.location,states:Object.fromEntries(Object.entries(block.permutation.getAllStates()).map(([key,value])=>[key.startsWith("__RIMEWEAVE_MOD_ID__"+':')?key.split(':')[1]:key,value]))}:null;}
${bedrockStatusOperations}
function gameOperation(op,a){
  if(op==="status.tick"||op.startsWith("attribute.")||op.startsWith("enchantment."))return nativeStatusOperation(op,a);
  if(op==='entity.find'){const value=nativeWorld.getEntity(a.id);return value?identity(value):null;}
  if(op.startsWith('data.')){
    const owner=a.id?nativeEntity(a.id):nativeWorld;
    const key="__RIMEWEAVE_MOD_ID__"+':'+a.key;
    if(op==='data.get')return owner.getDynamicProperty(key)??null;
    owner.setDynamicProperty(key,a.value===null?undefined:a.value);return;
  }
  if(op.startsWith('dimension.')){
    const dim=nativeDimension(a.dimension);
    switch(op){
      case 'dimension.entities':return dim.getEntities({...a.typeId&&{type:a.typeId},...a.location&&{location:a.location},...a.radius!==undefined&&{maxDistance:a.radius}}).map(identity);
      case 'dimension.spawn':return identity(dim.spawnEntity(a.typeId,a.position));
      case 'dimension.block':return blockInfo(dim.getBlock(a.position));
      case 'dimension.setBlock':{const block=dim.getBlock(a.position);if(a.states){const states=Object.fromEntries(Object.entries(a.states).map(([key,value])=>[key.includes(':')?key:"__RIMEWEAVE_MOD_ID__"+':'+key,value]));block.setPermutation(BlockPermutation.resolve(a.typeId,states));}else block.setType(a.typeId);return;}
      case 'dimension.raycastBlock':{const hit=dim.getBlockFromRay(a.origin,a.direction,{maxDistance:a.distance});if(!hit)return null;const position={x:hit.block.location.x+hit.faceLocation.x,y:hit.block.location.y+hit.faceLocation.y,z:hit.block.location.z+hit.faceLocation.z};return {position,distance:Math.hypot(position.x-a.origin.x,position.y-a.origin.y,position.z-a.origin.z),block:blockInfo(hit.block)};}
      case 'dimension.raycastEntities':return dim.getEntitiesFromRay(a.origin,a.direction,{maxDistance:a.distance}).map(hit=>({entity:identity(hit.entity),distance:hit.distance,position:{x:a.origin.x+a.direction.x*hit.distance,y:a.origin.y+a.direction.y*hit.distance,z:a.origin.z+a.direction.z*hit.distance}}));
    }
  }
  if(op.startsWith('inventory.')){
    const inventory=inventoryAt(a);if(op==='inventory.size')return inventory?.size??null;if(!inventory)throw Error('Inventory no longer loaded');
    switch(op){
      case 'inventory.get':return stackInfo(inventory.getItem(a.slot));
      case 'inventory.set':inventory.setItem(a.slot,a.stack?nativeStack(a.stack):undefined);return;
      case 'inventory.add':return inventory.addItem(nativeStack(a.stack))?.amount??0;
      case 'inventory.transfer':{const target=inventoryAt(a.target);if(!target)throw Error('Target inventory unavailable');const source=inventory.getItem(a.slot);if(!source)return 0;const remainder=inventory.transferItem(a.slot,target);return source.amount-(remainder?.amount??0);}
    }
  }
  const value=nativeEntity(a.id),health=()=>value.getComponent('minecraft:health');
  switch(op){
    case 'entity.snapshot':{const hp=health();return {position:value.location,velocity:value.getVelocity(),viewDirection:value.getViewDirection(),dimension:dimensionId(value.dimension),alive:value.isValid()&&(!hp||hp.currentValue>0),health:hp?.currentValue,maxHealth:hp?.effectiveMax,inventorySize:value.getComponent('minecraft:inventory')?.container?.size};}
    case 'entity.health':{const hp=health();if(!hp)throw Error('Entity has no health');hp.setCurrentValue(Math.min(a.value,hp.effectiveMax));return;}
    case 'entity.velocity':value.clearVelocity();value.applyImpulse(a.value);return;
    case 'entity.impulse':value.applyImpulse(a.value);return;
    case 'entity.teleport':value.teleport(a.location,{dimension:nativeDimension(a.location.dimension)});return;
    case 'entity.damage':{const causes={generic:'none',melee:'entityAttack',projectile:'projectile',magic:'magic',fire:'fire',fall:'fall',explosion:'entityExplosion'};return value.applyDamage(a.amount,{cause:causes[a.cause],...a.source&&{damagingEntity:nativeEntity(a.source)}});}
    case 'entity.addEffect':value.addEffect(a.typeId,a.duration,{amplifier:a.amplifier??0,showParticles:a.showParticles??true});return;
    case 'entity.removeEffect':value.removeEffect(a.typeId);return;
    case 'entity.remove':if(value.typeId==='minecraft:player')throw Error('Players cannot be removed');value.remove();return;
  }
  throw Error('Unknown game operation: '+op);
}
const gameAccess=createGameAccess(gameOperation,info=>{
  const initial=info.id,namespace=info.typeId.split(':')[0];
  return {id:initial,typeId:info.typeId,...info.name&&{name:info.name,sendMessage:text=>nativeEntity(initial).sendMessage(text),runCommand:cmd=>nativeEntity(initial).runCommand(cmd)},
    get state(){const state=nativeEntity(initial).getProperty(namespace+':state');return typeof state==='number'?entityStates.get(info.typeId)?.get(state):state;},
    triggerEvent(event){nativeEntity(initial).triggerEvent(event.includes(':')?event:namespace+':'+event);}
  };
});`;
