import { storageFormSource } from "./storage-form.mts";

/** Bedrock 26.50 uses the actual block entity and container, never an actor proxy. */
export const nativeStorageSource = (flow = false) => `
function installNativeStorage(world,system,plans,Form,notify=()=>{},icons={},liveUi,names={}){
  const byBlock=new Map(plans.map(plan=>[plan.block,plan])),observed=new Map();
  const key=(block)=>block.dimension.id+':'+block.location.x+','+block.location.y+','+block.location.z;
  const dataComponent=block=>block.getComponent('minecraft:dynamic_properties');
  const inventoryComponent=block=>block.getComponent('minecraft:inventory')?.container;
  function init(block,plan){
    const props=dataComponent(block);if(!props)return;
    if(!props.get('rw_initialized')){
      for(const [name,value] of Object.entries(plan.initialData??{}))props.set('rw:data:'+name,JSON.stringify(value));
      props.set('rw_initialized',true);
    }
    if(!plan.loot||props.get('rw_loot_filled'))return;
    const inventory=inventoryComponent(block);if(!inventory)return;
    const existing=Array.from({length:inventory.size},(_,i)=>inventory.getItem(i));
    if(existing.some(Boolean)){props.set('rw_loot_filled',true);return;}
    const manager=world.getLootTableManager(),table=manager.getLootTable(plan.loot);if(!table)throw Error('Container loot table unavailable: '+plan.loot);
    const items=manager.generateLootFromTable(table)??[],dropped=[];
    try{for(const item of items){const remainder=inventory.addItem(item);if(remainder){const {x,y,z}=block.location;dropped.push(block.dimension.spawnItem(remainder,{x:x+.5,y:y+.5,z:z+.5}));}}props.set('rw_loot_filled',true);}
    catch(error){for(let i=0;i<inventory.size;i++)inventory.setItem(i,existing[i]);for(const entity of dropped)entity.remove();throw error;}
  }
  function observe(block,plan){if(!plan.observe)return;const container=inventoryComponent(block);if(!container)return;const id=key(block);if(!observed.has(id))observed.set(id,{dimension:block.dimension,position:block.location,plan,items:read(container)});}
  function read(container){return Array.from({length:container.size},(_,slot)=>{const item=container.getItem(slot);return item?{typeId:item.typeId,count:item.amount}:undefined;});}
  const readItems=(container,size)=>Array.from({length:size},(_,slot)=>container.getItem(slot));
  ${storageFormSource(flow)}
  if(plans.length){
    system.beforeEvents.startup.subscribe(e=>{for(const plan of plans)e.blockComponentRegistry.registerCustomComponent(plan.component,{
      onPlace(event){init(event.block,plan);observe(event.block,plan);},
      ...(plan.display?{onPlayerInteract({block,player}){
        const dimension=block.dimension,position=block.location;
        if(player)system.run(()=>open(player,dimension,position,plan));
      }}:{}),
    });});
    world.afterEvents.blockContainerOpened.subscribe(({block})=>{const plan=byBlock.get(block.typeId);if(plan){init(block,plan);observe(block,plan);}});
    system.runInterval(()=>{for(const [id,entry] of observed){try{const block=entry.dimension.getBlock(entry.position);if(!block||block.typeId!==entry.plan.block){observed.delete(id);continue;}const container=inventoryComponent(block);if(!container){observed.delete(id);continue;}const next=read(container);for(let slot=0;slot<next.length;slot++){const a=entry.items[slot],b=next[slot];if(a?.typeId===b?.typeId&&a?.count===b?.count)continue;notify(entry.plan.block,{block:{typeId:block.typeId,dimensionId:block.dimension.id,...block.location},slot,...(a?{previous:a}:{}),...(b?{current:b}:{})});}entry.items=next;}catch(error){observed.delete(id);console.warn('Rimeweave native container observation: '+error);}}},2);
  }
  function resolve(dimension,pos){const block=dimension.getBlock(pos);if(!block)return;const plan=byBlock.get(block.typeId);if(plan){init(block,plan);observe(block,plan);}return inventoryComponent(block);}
  resolve.owner=(dimension,pos)=>{const block=dimension.getBlock(pos),plan=block&&byBlock.get(block.typeId);if(!plan)return;init(block,plan);const props=dataComponent(block);if(props)return {getDynamicProperty:key=>props.get(key),setDynamicProperty:(key,value)=>props.set(key,value)};};
  return resolve;
}
`;
