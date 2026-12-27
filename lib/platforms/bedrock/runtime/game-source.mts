import { bedrockStatusOperations } from "../content/status.mts";
/** Native Script API operations used by the shared SDK entity handles. */
export function gameSource(render = "", capture = "", packed = false) { return `
const soundNames = new Map(Object.entries({
  "minecraft:entity.warden.roar": "mob.warden.roar",
  "minecraft:entity.generic.eat": "random.eat",
  "minecraft:block.snow.break": "dig.snow",
  "minecraft:block.amethyst_block.break": "break.amethyst_block",
  "minecraft:entity.player.attack.strong": "game.player.attack.strong",
  "minecraft:block.conduit.activate": "conduit.activate",
  "minecraft:block.vault.insert_item": "vault.insert_item",
  "minecraft:block.fire.ambient": "fire.fire",
  "minecraft:entity.blaze.shoot": "mob.blaze.shoot",
  "minecraft:entity.snow_golem.shoot": "mob.snowgolem.shoot",
  "minecraft:block.water.ambient": "liquid.water",
  "minecraft:block.anvil.destroy": "random.anvil_break",
  "minecraft:block.anvil.land": "random.anvil_land",
  "minecraft:block.gravel.break": "dig.gravel",
  "minecraft:entity.tnt.primed": "random.fuse",
  "minecraft:entity.sheep.shear": "mob.sheep.shear",
  "minecraft:entity.generic.explode": "random.explode",
  "minecraft:entity.drowned.ambient": "mob.drowned.say",
  "minecraft:block.note_block.harp": "note.harp",
  "minecraft:block.note_block.chime": "note.chime",
  "minecraft:block.brewing_stand.brew": "random.potion.brewed"
}));
const dimensionIds = new Set(["overworld", "nether", "end"]);
function nativeDimension(name){
  const dimension=nativeWorld.getDimension(name==='end'?'the_end':name);
  if(name.includes(':')) dimensionIds.add(name);
  return dimension;
}
function dimensionId(value){return value.id.replace(/^minecraft:/,'').replace(/^the_end$/,'end');}
function identity(value){return {id:value.id,typeId:value.typeId,...(value.typeId==='minecraft:player'?{name:value.name}:{})};}
function nativeEntity(id){const value=nativeWorld.getEntity(id);if(!value)throw Error('Entity no longer loaded: '+id);return value;}
function nativeInventory(value){const inventory=value.getComponent('minecraft:inventory')?.container;if(!inventory)throw Error('Entity has no inventory');return inventory;}
function nativeStack(stack){const value=new ItemStack(stack.typeId,stack.count);return value;}
function stackInfo(stack){return toolItemSnapshot(stack)??null;}
function inventoryAt(a){return a.id?nativeInventory(nativeEntity(a.id)):storageInventory(nativeDimension(a.dimension),a.position);}
function blockInfo(block){return block?{typeId:block.typeId,position:block.location,states:Object.fromEntries(Object.entries(block.permutation.getAllStates()).map(([key,value])=>[key.startsWith("__RIMEWEAVE_MOD_ID__"+':')?key.split(':')[1]:key,value]))}:null;}
${bedrockStatusOperations}
function playerOperation(player,op,a){
  if(player.typeId!=="minecraft:player")throw Error("Expected a player");
  switch(op){
    ${render}
    case "player.selected.get":return player.selectedSlotIndex;
    case "player.selected.set":player.selectedSlotIndex=a.value;return;
    case "player.mode.get":return player.getGameMode().toLowerCase();
    case "player.mode.set":player.setGameMode("__RIMEWEAVE_GAME_MODE_STYLE__"==="capitalized"?a.mode[0].toUpperCase()+a.mode.slice(1):a.mode);return;
    case "player.scale.get":return player.getComponent("minecraft:scale")?.value ?? 1;
    case "player.movement":{
      const axes=player.inputInfo?.getMovementVector?.();
      return {sneaking:player.isSneaking,sprinting:player.isSprinting,swimming:player.isSwimming,onGround:player.isOnGround,
        ...(axes && {input:{forward:axes.y,right:-axes.x}})};
    }
    case "player.experience":return {level:player.level,points:player.xpEarnedAtCurrentLevel,nextLevelPoints:player.totalXpNeededForNextLevel};
    case "player.experience.add":player.addExperience(a.amount);return;
    case "player.loot":player.runCommand('loot give @s loot "rimeweave/'+a.tableId+'"');return;
    case "player.levels.add":player.addLevels(a.amount);return;
    case "player.animation.play":player.playAnimation("animation."+"__RIMEWEAVE_MOD_ID__"+".player."+a.name,{controller:"controller.animation."+"__RIMEWEAVE_MOD_ID__"+".player",stopExpression:a.repeat==="once"?"query.all_animations_finished":"0.0"});return;
    case "player.animation.stop":player.playAnimation("animation."+"__RIMEWEAVE_MOD_ID__"+".player.stop",{controller:"controller.animation."+"__RIMEWEAVE_MOD_ID__"+".player",stopExpression:"query.all_animations_finished"});return;
    case "player.fog.set":{
      const layer="__RIMEWEAVE_MOD_ID__"+".rimeweave.fog."+a.layer;
      // The command fog stack survives world reloads, so save its active entry with the player.
      const previous=player.getDynamicProperty(layer);
      if(previous===a.fogId)return;
      if(previous!==undefined){
        player.runCommand('fog @s remove "'+layer+'"');
        player.setDynamicProperty(layer);
      }
      if(a.fogId!==undefined){
        const result=player.runCommand('fog @s push "'+a.fogId+'" "'+layer+'"');
        if(!result.successCount)throw Error('Cannot push fog: '+a.fogId);
        player.setDynamicProperty(layer,a.fogId);
      }
      return;
    }
    case "player.actionBar":player.onScreenDisplay.setActionBar(a.text);return;
    case "player.title":player.onScreenDisplay.setTitle(a.text,{subtitle:a.subtitle,fadeInDuration:a.fadeInTicks,stayDuration:a.stayTicks,fadeOutDuration:a.fadeOutTicks});return;
    case "player.cooldown.reduce":{
      const remaining=player.getItemCooldown(a.category);
      if(remaining>0)player.startItemCooldown(a.category,Math.max(0,remaining-a.ticks));
      return;
    }
    case "player.equipment.damage":
    case "player.equipment.get":
    case "player.equipment.set":
    case "player.equipment.swap":{
      const names={mainhand:"Mainhand",offhand:"Offhand",head:"Head",chest:"Chest",legs:"Legs",feet:"Feet"};
      const name=names[a.slot],equipment=player.getComponent("minecraft:equippable");
      if(!name||!equipment)throw Error("Player equipment unavailable");
      const previous=equipment.getEquipment(name);
      if(op==="player.equipment.damage"){
        const dur=previous?.getComponent("minecraft:durability");
        if(!dur)return false;
        if(dur.damage+a.amount>=dur.maxDurability)return equipment.setEquipment(name,undefined);
        dur.damage+=a.amount;
        return equipment.setEquipment(name,previous);
      }
      if(op==="player.equipment.get")return stackInfo(previous);
      const armor=a.slot!=="mainhand"&&a.slot!=="offhand";
      if(op==="player.equipment.set"){
        if(armor&&a.stack?.count>1)return false;
        return equipment.setEquipment(name,a.stack?nativeStack(a.stack):undefined);
      }
      const inventory=nativeInventory(player);
      if(a.slot==="mainhand"&&a.index===player.selectedSlotIndex)return true;
      const incoming=inventory.getItem(a.index);
      if(armor&&incoming?.amount>1)return false;
      if(!equipment.setEquipment(name,incoming))return false;
      try{inventory.setItem(a.index,previous);}
      catch(error){equipment.setEquipment(name,previous);throw error;}
      return true;
    }
  }
  throw Error("Unknown player operation: "+op);
}
// The stable API on older engines lacks an AABB query. Use conservative body
// sizes when it is absent, and keep only the two most recent tick samples.
let bodyTick=-1,previousBodies=new Map(),currentBodies=new Map();
function entityBody(value){
  const now=nativeSystem.currentTick;
  if(now!==bodyTick){previousBodies=bodyTick===now-1?currentBodies:new Map();currentBodies=new Map();bodyTick=now;}
  const position=value.location;
  currentBodies.set(value.id,position);
  const animal=value.typeId!=="minecraft:player" && value.matches({families:["animal"]});
  const size=value.getAABB?.()?.extent;
  const factor=value.typeId==="minecraft:player"?value.getComponent("minecraft:scale")?.value??1:1;
  const fallback=value.typeId==="minecraft:player"?[.6*factor,1.8*factor]:/:(axolotl|chicken|rabbit)$/.test(value.typeId)?[.75,.8]:/:(horse|camel|donkey|mule)$/.test(value.typeId)?[1.7,2.5]:[1,1.6];
  return {position,previous:previousBodies.get(value.id)??position,width:size?2*Math.max(size.x,size.z):fallback[0],height:size?2*size.y:fallback[1],factor,animal};
}
function freePosition(value,{target,min,max,sizeRatio}){
  const body=entityBody(value),r=body.width*sizeRatio/2-.0001,h=body.height*sizeRatio-.0001;
  const clamp=(key,n)=>Math.max(min[key],Math.min(max[key],n));
  const x=clamp('x',target.x),y=clamp('y',target.y),z=clamp('z',target.z);
  const seen=new Set();
  for(const [dx,dy,dz] of [[0,0,0],[0,.5,0],[0,1,0],[.5,0,0],[-.5,0,0],[0,0,.5],[0,0,-.5],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]]){
    const at={x:clamp('x',x+dx),y:clamp('y',y+dy),z:clamp('z',z+dz)};
    let clear=true;
    for(let i=Math.floor(at.x-r);clear&&i<=at.x+r;i++)for(let j=Math.floor(at.y+.0001);clear&&j<=at.y+h;j++)for(let k=Math.floor(at.z-r);k<=at.z+r;k++){
      const key=i+','+j+','+k;
      if(seen.has(key))continue;
      let block;
      try{block=value.dimension.getBlock({x:i,y:j,z:k});}catch{return null;}
      if(!block||(!block.isAir&&!/^minecraft:(air|cave_air|void_air|short_grass|tall_grass|fern|large_fern|water)$/.test(block.typeId))){clear=false;break;}
      seen.add(key);
    }
    if(clear)return at;
  }
  return null;
}
function gameOperation(op,a){
  if(op==="status.tick"||op.startsWith("attribute.")||op.startsWith("enchantment."))return nativeStatusOperation(op,a);
  if(op==='entity.find'){const value=nativeWorld.getEntity(a.id);return value?identity(value):null;}
  if(op.startsWith('itemData.')){
    const slot=heldSlot(nativeEntity(a.id),a.hand),stack=slot?.getItem();
    const held=stack?.typeId===a.typeId && (a.token?stack.getDynamicProperty("__RIMEWEAVE_MOD_ID__"+":instance")===a.token:stack.maxAmount>1);
    if(op==="itemData.valid")return held;
    if(!held||!a.token)throw Error("Item no longer held");
    const key="__RIMEWEAVE_MOD_ID__"+":data."+a.key;
    if(op==="itemData.get")return stack.getDynamicProperty(key)??null;
    stack.setDynamicProperty(key,a.value===null?undefined:a.value);slot.setItem(stack);return;
  }
  if(op.startsWith('data.')){
    const owner=a.id?nativeEntity(a.id):nativeWorld;
    const key="__RIMEWEAVE_MOD_ID__"+':'+a.key;
    if(op==='data.get')return owner.getDynamicProperty(key)??null;
    owner.setDynamicProperty(key,a.value===null?undefined:a.value);return;
  }
  if(op.startsWith('blockData.')){
    const dim=nativeDimension(a.dimension),block=dim.getBlock(a.position),owner=storageInventory.owner(dim,a.position);
    if(op==='blockData.type')return owner?block.typeId:null;
    if(!owner||block.typeId!==a.typeId)throw Error('Block entity no longer available');
    const key='rw:data:'+a.key;if(op==='blockData.get')return owner.getDynamicProperty(key)??null;
    owner.setDynamicProperty(key,a.value===null?undefined:a.value);return;
  }
  if(op.startsWith('dimension.')){
    const dim=nativeDimension(a.dimension);
    switch(op){
      case 'dimension.sound':dim.playSound(soundNames.get(a.sound) ?? a.sound,a.position,{volume:a.volume??1,pitch:a.pitch??1});return;
      case 'dimension.entities':return dim.getEntities({...a.typeId&&{type:a.typeId},...a.location&&{location:a.location},...a.radius!==undefined&&{maxDistance:a.radius}}).map(identity);
      case 'dimension.weather':nativeWorld.getDimension("overworld").setWeather(({rain:"Rain",thunder:"Thunder",clear:"Clear"})[a.weather]);return;
      case 'dimension.rainingAt':{
        if(a.dimension!=="overworld" || !["Rain","Thunder"].includes(dim.getWeather?.()))return false;
        const roof=dim.getTopmostBlock?.({x:Math.floor(a.position.x),z:Math.floor(a.position.z)});
        return !!roof && roof.location.y<a.position.y;
      }
      case 'dimension.timeOfDay':return nativeWorld.getTimeOfDay();
      case 'dimension.destroyBlock':{
        const pos=[a.position.x,a.position.y,a.position.z].map(Math.floor);
        return dim.runCommand("setblock "+pos.join(" ")+" air [] destroy").successCount>0;
      }
      case 'dimension.spawn':{
        const e=dim.spawnEntity(a.typeId,a.position);
        if(a.owner){const projectile=e.getComponent('minecraft:projectile');if(projectile)projectile.owner=nativeEntity(a.owner);}
        return identity(e);
      }
      ${capture}
      case 'dimension.block':return blockInfo(dim.getBlock(a.position));
      case 'dimension.redstone':return dim.getBlock(a.position)?.getRedstonePower()??0;
      case 'dimension.setBlock':{const block=dim.getBlock(a.position);if(a.states){const states=Object.fromEntries(Object.entries(a.states).map(([key,value])=>[key.includes(':')?key:"__RIMEWEAVE_MOD_ID__"+':'+key,value]));block.setPermutation(BlockPermutation.resolve(a.typeId,states));}else block.setType(a.typeId);return;}
      case 'dimension.raycastBlock':{const hit=dim.getBlockFromRay(a.origin,a.direction,{maxDistance:a.distance});if(!hit)return null;const position={x:hit.block.location.x+hit.faceLocation.x,y:hit.block.location.y+hit.faceLocation.y,z:hit.block.location.z+hit.faceLocation.z};return {position,distance:Math.hypot(position.x-a.origin.x,position.y-a.origin.y,position.z-a.origin.z),block:blockInfo(hit.block)};}
      case 'dimension.raycastEntities':return dim.getEntitiesFromRay(a.origin,a.direction,{maxDistance:a.distance}).map(hit=>({entity:identity(hit.entity),distance:hit.distance,position:{x:a.origin.x+a.direction.x*hit.distance,y:a.origin.y+a.direction.y*hit.distance,z:a.origin.z+a.direction.z*hit.distance}}));
    }
  }
  if(op.startsWith('inventory.')){
    const inventory=inventoryAt(a);if(op==='inventory.size')return inventory?.size??null;if(!inventory)throw Error('Inventory no longer loaded');
    switch(op){
      case 'inventory.has':
      case 'inventory.take':{
        let remaining=a.stack.count;
        const slots=[];
        for(let i=0;i<inventory.size&&remaining>0;i++){
          const item=inventory.getItem(i);
          if(item?.typeId!==a.stack.typeId)continue;
          const amount=Math.min(remaining,item.amount);
          slots.push({i,item,amount});remaining-=amount;
        }
        if(remaining)return false;
        if(op==='inventory.take')for(const {i,item,amount} of slots){
          if(amount===item.amount)inventory.setItem(i,undefined);
          else {item.amount-=amount;inventory.setItem(i,item);}
        }
        return true;
      }
      case 'inventory.exchange':{
        const changes=[];
        for(const {slot,input,result} of a.edits){
          const old=inventory.getItem(slot);
          if(old?.typeId!==input.typeId||old.amount<input.count)return false;
          if(old.lockMode && old.lockMode!=='none')return false;
          const left=old.amount-input.count;
          if(result&&left)return false;
          const next=left?old.clone():result?nativeStack(result):undefined;
          if(left)next.amount=left;
          if(result&&next.amount!==result.count)return false;
          changes.push({slot,old,next});
        }
        if(inventory.rwStructureInventory){
          const items=Array.from({length:inventory.size},(_,index)=>inventory.getItem(index));
          for(const change of changes)items[change.slot]=change.next;
          inventory.replace(items);
        }else{
          let written=0;
          try{
            for(const {slot,next} of changes){inventory.setItem(slot,next);written++;}
          }catch(error){
            while(written>0){const {slot,old}=changes[--written];inventory.setItem(slot,old);}
            throw error;
          }
        }
        return true;
      }
      case 'inventory.get':return stackInfo(inventory.getItem(a.slot));
      case 'inventory.set':inventory.setItem(a.slot,a.stack?nativeStack(a.stack):undefined);return;
      case 'inventory.add':return inventory.addItem(nativeStack(a.stack))?.amount??0;
      case 'inventory.transfer':{const target=inventoryAt(a.target);if(!target)throw Error('Target inventory unavailable');if(storageInventory.transfer)return storageInventory.transfer(inventory,a.slot,target);const source=inventory.getItem(a.slot);if(!source)return 0;const remainder=inventory.transferItem(a.slot,target);return source.amount-(remainder?.amount??0);}
    }
  }
  const value=nativeEntity(a.id);if(op.startsWith("player."))return playerOperation(value,op,a);
  const health=()=>value.getComponent('minecraft:health');
  switch(op){
    case "entity.visual.apply":
      ${packed ? "propertySync.apply(value, a.patch);" : 'for(const [key,angle] of Object.entries(a.patch))value.setProperty("__RIMEWEAVE_MOD_ID__"+":rw_view_"+key,angle);'}
      return;
    case "entity.visual.supported":
    case "entity.visual.set": {
      const viewer = nativeEntity(a.viewer);
      const supported = typeof viewer.setPropertyOverrideForEntity === "function"
        && typeof viewer.removePropertyOverrideForEntity === "function";
      if (op === "entity.visual.supported") return supported;
      if (!supported) throw Error("Viewer visuals require @minecraft/server 1.19.0 or newer");
      ${packed ? "propertySync.override(value, viewer, a.key, a.value);" : `const name = "__RIMEWEAVE_MOD_ID__" + ":rw_view_" + a.key;
      if (a.value === null) viewer.removePropertyOverrideForEntity(value, name);
      else viewer.setPropertyOverrideForEntity(value, name, a.value);`}
      return;
    }
    case 'entity.passengers':return (value.getComponent('minecraft:rideable')?.getRiders()??[]).map(identity);
    case 'entity.target':return value.target ? identity(value.target) : null;
    case 'entity.hostile':return value.matches({families:['monster']});
    case 'entity.vehicle':{const vehicle=value.getComponent('minecraft:riding')?.entityRidingOn;return vehicle?identity(vehicle):null;}
    case 'entity.eye':return value.getHeadLocation();
    case 'entity.ride':return nativeEntity(a.vehicle).getComponent('minecraft:rideable')?.addRider(value)??false;
    case 'entity.dismount':{const vehicle=value.getComponent('minecraft:riding')?.entityRidingOn;vehicle?.getComponent('minecraft:rideable')?.ejectRider(value);return;}
    case 'entity.scale.set':{
      const factors=__RW_SCALE_FACTORS__;
      const index=factors.reduce((best,n,i)=>Math.abs(n-a.factor)<Math.abs(factors[best]-a.factor)?i:best,0);
      value.triggerEvent("__RIMEWEAVE_MOD_ID__"+":rw_scale_"+index);
      return;
    }
    case 'entity.body':return entityBody(value);
    case 'entity.findFreePosition':return freePosition(value,a);
    case 'entity.pose':return {position:value.location,yaw:value.getRotation().y,onGround:value.isOnGround};
    case 'entity.rotation.get':{const r=value.getRotation();return {pitch:r.x,yaw:r.y};}
    case 'entity.rotation.set':value.setRotation({x:a.pitch,y:a.yaw});return;
    case 'entity.equip':{
      const slot=a.slot==='mainhand'?'Mainhand':a.slot==='offhand'?'Offhand':a.slot[0].toUpperCase()+a.slot.slice(1);
      return value.getComponent('minecraft:equippable')?.setEquipment(slot,nativeStack(a.stack)) ?? false;
    }
    case 'entity.explode':value.dimension.createExplosion(value.location,a.power,{source:value,causesFire:a.fire,breaksBlocks:a.breaksBlocks && (!a.mobGriefing || nativeWorld.gameRules?.mobGriefing!==false)});return;
    case 'entity.tags':return value.getTags().sort();
    case 'entity.tag.add':return value.addTag(a.tag);
    case 'entity.tag.remove':return value.removeTag(a.tag);
    case 'entity.snapshot':{const hp=health();return {position:value.location,velocity:value.getVelocity(),viewDirection:value.getViewDirection(),dimension:dimensionId(value.dimension),alive:(typeof value.isValid==='function'?value.isValid():value.isValid)&&(!hp||hp.currentValue>0),health:hp?.currentValue,maxHealth:hp?.effectiveMax,inventorySize:value.getComponent('minecraft:inventory')?.container?.size};}
    case 'entity.baseMaxHealth':return false; // Bedrock uses native health component groups.
    case 'entity.health':{const hp=health();if(!hp)throw Error('Entity has no health');hp.setCurrentValue(Math.min(a.value,hp.effectiveMax));return;}
    case 'entity.velocity':{const projectile=value.getComponent('minecraft:projectile');if(projectile)projectile.shoot(a.value);else{value.clearVelocity();value.applyImpulse(a.value);}return;}
    case 'entity.impulse':value.applyImpulse(a.value);return;
    case 'entity.teleport':{
      const options={dimension:nativeDimension(a.location.dimension)};
      const r=a.rotation;
      if(r && 'relativeYaw' in r){
        const current=value.getRotation();
        options.rotation={x:Math.max(-90,Math.min(90,current.x+(r.relativePitch??0))),y:current.y+r.relativeYaw};
      }else if(r)options.rotation={x:r.pitch,y:r.yaw};
      value.teleport(a.location,options);return;
    }
    case 'entity.damage':{const causes={generic:'none',melee:'entityAttack',projectile:'projectile',magic:'magic',fire:'fire',fall:'fall',explosion:'entityExplosion'};return value.applyDamage(a.amount,{cause:a.damageType==="minecraft:lightning_bolt"?"lightning":a.damageType==="minecraft:drown"?"drowning":causes[a.cause],...a.source&&{damagingEntity:nativeEntity(a.source)}});}
    case 'entity.addEffect':value.addEffect(a.typeId==='minecraft:hero_of_the_village'?'minecraft:village_hero':a.typeId,a.duration,{amplifier:a.amplifier??0,showParticles:a.showParticles??true});return;
    case 'entity.removeEffect':value.removeEffect(a.typeId==='minecraft:hero_of_the_village'?'minecraft:village_hero':a.typeId);return;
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
}, "__RIMEWEAVE_MOD_ID__", true);`; }

export const bedrockGameSource = gameSource();
