import { storageFormSource } from "./storage-form.mts";

/**
 * Legacy Bedrock cannot expose inventory on a custom block. Use the same engine
 * structure persistence used by community ItemStack databases, with a vanilla
 * barrel (not an entity) as a synchronous serialization surface.
 */
export const bedrockStorageSource = (flow = false) => `
function installStorage(world,system,plans,Form,notify=()=>{},icons={},liveUi,names={}){
  const byBlock=new Map(plans.map(plan=>[plan.block,plan]));
  const cache=new Map(),busy=new Set();
  const at=p=>({x:Math.floor(p.x),y:Math.floor(p.y),z:Math.floor(p.z)});
  const key=(dimension,pos)=>'rw:block:'+dimension.id+':'+pos.x+','+pos.y+','+pos.z;
  const copy=item=>item?.clone();
  const readItems=(container,size)=>Array.from({length:size},(_,slot)=>container.getItem(slot));
  const snapshot=item=>item?{typeId:item.typeId,count:item.amount}:undefined;
  function record(dimension,pos,plan){
    const id=key(dimension,pos),stored=world.getDynamicProperty(id);
    const result=stored?JSON.parse(stored):{type:plan.block,pages:[],data:Object.fromEntries(Object.entries(plan.initialData).map(([k,v])=>[k,JSON.stringify(v)])),lootFilled:false};
    if(result.type!==plan.block)throw Error('Storage at this position belongs to another block');
    return result;
  }
  function withBarrel(dimension,pos,page,operation){
    const id=key(dimension,pos),block=dimension.getBlock(pos);
    if(!block||busy.has(id))throw Error('Storage block is unavailable');
    const original=block.permutation;
    busy.add(id);
    let inventory;
    try{
      if(page)world.structureManager.place(page,dimension,pos,{includeBlocks:true,includeEntities:false});
      else block.setType('minecraft:barrel');
      inventory=dimension.getBlock(pos)?.getComponent('minecraft:inventory')?.container;
      if(!inventory||inventory.size!==27)throw Error('Could not access vanilla barrel inventory');
      return operation(inventory);
    }finally{
      try{inventory?.clearAll();}finally{dimension.getBlock(pos).setPermutation(original);busy.delete(id);}
    }
  }
  function load(dimension,pos,plan){
    const id=key(dimension,pos),existing=cache.get(id);
    if(existing)return existing;
    const state=record(dimension,pos,plan),items=Array(plan.size).fill(undefined);
    for(let page=0;page<state.pages.length;page++)if(state.pages[page]){
      const count=Math.min(27,plan.size-page*27);
      const values=withBarrel(dimension,pos,state.pages[page],container=>readItems(container,count));
      for(let slot=0;slot<count;slot++)items[page*27+slot]=values[slot];
    }
    const entry={state,items};
    cache.set(id,entry);
    // Keep the active menu data hot without retaining every container ever read.
    if(cache.size>256)cache.delete(cache.keys().next().value);
    return entry;
  }
  function save(dimension,pos,plan,items,state){
    const oldPages=state.pages,newPages=[];
    const namespace=plan.block.split(':')[0];
    try{
      for(let offset=0;offset<items.length;offset+=27){
        const slice=items.slice(offset,offset+27);
        if(!slice.some(Boolean)){newPages.push(null);continue;}
        const name=namespace+':rw_storage_'+system.currentTick+'_'+Math.random().toString(36).slice(2);
        withBarrel(dimension,pos,undefined,container=>{
          slice.forEach((item,slot)=>container.setItem(slot,item));
          world.structureManager.createFromWorld(name,dimension,pos,pos,{includeBlocks:true,includeEntities:false,saveMode:StructureSaveMode.World});
        });
        newPages.push(name);
      }
      const next={...state,pages:newPages};
      const entry={state:next,items:items.map(copy)};
      world.setDynamicProperty(key(dimension,pos),JSON.stringify(next));
      cache.set(key(dimension,pos),entry);
    }catch(error){
      for(const page of newPages)if(page)world.structureManager.delete(page);
      throw error;
    }
    // The new inventory is committed. Cleanup failures must not undo the player's side.
    for(const page of oldPages)if(page){
      try{world.structureManager.delete(page);}
      catch(error){console.warn('Rimeweave old storage page: '+error);}
    }
  }
  function insert(items,stack){
    const remainder=copy(stack);
    for(let slot=0;slot<items.length&&remainder.amount>0;slot++){
      const current=items[slot];
      if(!current||!current.isStackableWith(remainder))continue;
      const amount=Math.min(current.maxAmount-current.amount,remainder.amount);
      if(!amount)continue;
      const next=current.clone();next.amount+=amount;items[slot]=next;
      if(amount===remainder.amount)return;
      remainder.amount-=amount;
    }
    for(let slot=0;slot<items.length;slot++)if(!items[slot]){items[slot]=remainder;return;}
    return remainder;
  }
  function notifyChanges(plan,dimension,pos,previous,current,player){
    if(!plan.observe)return;
    for(let slot=0;slot<current.length;slot++){
      const a=snapshot(previous[slot]),b=snapshot(current[slot]);
      if(a?.typeId===b?.typeId&&a?.count===b?.count)continue;
      notify(plan.block,{block:{typeId:plan.block,dimensionId:dimension.id,...pos},slot,...(a?{previous:a}:{}),...(b?{current:b}:{}),...(player?{player:{id:player.id,name:player.name}}:{})});
    }
  }
  function inventory(dimension,pos,plan){
    const id=key(dimension,pos);
    function current(){return load(dimension,pos,plan);}
    function write(items,player){
      const previous=current();
      save(dimension,pos,plan,items,previous.state);
      try{notifyChanges(plan,dimension,pos,previous.items,items,player);}
      catch(error){console.warn('Rimeweave container listener: '+error);}
    }
    const entry=current();
    if(plan.loot&&!entry.state.lootFilled){
      const items=withBarrel(dimension,pos,undefined,container=>{
        dimension.runCommand('loot insert '+pos.x+' '+pos.y+' '+pos.z+' loot "'+plan.loot+'"');
        return readItems(container,Math.min(27,plan.size));
      });
      const all=entry.items.slice();
      for(const item of items)if(item)insert(all,item);
      save(dimension,pos,plan,all,{...entry.state,lootFilled:true});
    }
    return {size:plan.size,rwStructureInventory:true,
      getItem(slot){return copy(current().items[slot]);},
      setItem(slot,item){const items=current().items.slice();if(slot<0||slot>=items.length)throw Error('Invalid storage slot');items[slot]=copy(item);write(items);},
      addItem(item){const items=current().items.slice(),remainder=insert(items,item);write(items);return remainder;},
      replace(items,player){write(items,player);},
      get location(){return id;}
    };
  }
  function resolve(dimension,position){
    const pos=at(position),block=dimension.getBlock(pos),plan=block&&byBlock.get(block.typeId);
    return plan?.container?inventory(dimension,pos,plan):block?.getComponent('minecraft:inventory')?.container;
  }
  resolve.owner=(dimension,position)=>{
    const pos=at(position),block=dimension.getBlock(pos),plan=block&&byBlock.get(block.typeId);if(!plan)return;
    const id=key(dimension,pos);
    const property=name=>id+':data:'+name;
    return {getDynamicProperty(name){
      const state=record(dimension,pos,plan);
      return world.getDynamicProperty(property(name))??state.data[name];
    },setDynamicProperty(name,value){
      const state=record(dimension,pos,plan);
      if(!world.getDynamicProperty(id))world.setDynamicProperty(id,JSON.stringify(state));
      world.setDynamicProperty(property(name),value);
      if(Object.hasOwn(state.data,name)){
        delete state.data[name];world.setDynamicProperty(id,JSON.stringify(state));
        const entry=cache.get(id);if(entry)entry.state=state;
      }
    }};
  };
  resolve.isBusy=(dimension,position)=>busy.has(key(dimension,at(position)));
  function overwrite(container,items,player){
    if(container.rwStructureInventory)container.replace(items,player);
    else items.forEach((item,slot)=>container.setItem(slot,item));
  }
  resolve.transfer=(source,slot,target,player)=>{
    if(source===target||(source.location&&source.location===target.location))return 0;
    if(!source.rwStructureInventory&&!target.rwStructureInventory){const item=source.getItem(slot);return item?item.amount-(source.transferItem(slot,target)?.amount??0):0;}
    const item=source.getItem(slot);if(!item)return 0;
    const previous=readItems(target,target.size),next=previous.map(copy),remainder=insert(next,item);
    const moved=item.amount-(remainder?.amount??0);if(!moved)return 0;
    overwrite(target,next,player);
    try{const sourceItems=readItems(source,source.size);sourceItems[slot]=remainder;overwrite(source,sourceItems,player);}
    catch(error){overwrite(target,previous,player);throw error;}
    return moved;
  };
  ${storageFormSource(flow)}
  function destroy(dimension,pos,plan){
    const id=key(dimension,pos);if(busy.has(id))return;if(!world.getDynamicProperty(id)){cache.delete(id);return;}
    const entry=load(dimension,pos,plan),dropped=[];
    try{
      for(const item of entry.items)if(item)dropped.push(dimension.spawnItem(item,{x:pos.x+.5,y:pos.y+.5,z:pos.z+.5}));
      world.setDynamicProperty(id,undefined);
    }catch(error){for(const entity of dropped)entity.remove();throw error;}
    cache.delete(id);
    for(const property of world.getDynamicPropertyIds?.()??[])
      if(property.startsWith(id+':data:'))world.setDynamicProperty(property,undefined);
    for(const page of entry.state.pages)if(page)world.structureManager.delete(page);
  }
  // Read and retire saved hosts from the previous SDK only. New packs do not
  // define or spawn them. Keeping the previous definition during a world upgrade
  // allows its native stacks to be copied before removal.
  function migrate(host){
    const plan=plans.find(p=>host.typeId===p.block.split(':')[0]+':rw_storage_'+p.block.split(':')[1]);
    if(!plan)return;
    const dimension=host.dimension,pos=at(host.location),block=dimension.getBlock(pos);
    if(block?.typeId!==plan.block)return;
    const source=host.getComponent('minecraft:inventory')?.container;
    if(source&&plan.container){
      const entry=load(dimension,pos,plan),items=entry.items.map(copy),original=readItems(source,source.size);
      for(let slot=0;slot<original.length;slot++)if(original[slot]){
        if(slot<items.length&&!items[slot])items[slot]=original[slot];
        else if(insert(items,original[slot]))throw Error('Migrating old storage would exceed capacity');
      }
      save(dimension,pos,plan,items,{...entry.state,lootFilled:entry.state.lootFilled||Boolean(host.getDynamicProperty('rw:loot_filled'))});
      try{source.clearAll();}catch(error){save(dimension,pos,plan,entry.items,load(dimension,pos,plan).state);throw error;}
    }
    host.remove();console.warn('Rimeweave migrated legacy storage '+plan.block+' at '+pos.x+','+pos.y+','+pos.z);
  }
  if(plans.length){
    (world.beforeEvents.worldInitialize??system.beforeEvents.startup).subscribe(event=>{
      for(const plan of plans)event.blockComponentRegistry.registerCustomComponent(plan.component,{
        onPlayerInteract({player,block}){if(player&&plan.container&&!busy.has(key(block.dimension,at(block.location)))){const dimension=block.dimension,pos=at(block.location);system.run(()=>open(player,dimension,pos,plan));}},
        [liveUi?"onPlayerBreak":"onPlayerDestroy"]({block}){destroy(block.dimension,at(block.location),plan);}
      });
    });
    world.afterEvents?.blockExplode?.subscribe(({block,explodedBlockPermutation})=>{const plan=byBlock.get(explodedBlockPermutation.type.id);if(plan)destroy(block.dimension,at(block.location),plan);});
    world.afterEvents?.entityLoad?.subscribe(({entity})=>{try{migrate(entity);}catch(error){console.warn('Rimeweave legacy storage migration: '+error);}});
    system.runTimeout?.(()=>{
      for(const name of ['overworld','nether','the_end'])for(const plan of plans){
        const type=plan.block.split(':')[0]+':rw_storage_'+plan.block.split(':')[1];
        let hosts;try{hosts=world.getDimension(name).getEntities({type});}catch{continue;}
        for(const host of hosts)try{migrate(host);}catch(error){console.warn('Rimeweave legacy storage migration: '+error);}
      }
    },20);
  }
  return resolve;
}
`;
