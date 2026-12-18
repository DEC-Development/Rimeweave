import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import type { Files } from "../../build/artifacts.mts";

export function storagePlans(c: Config, content: ContentDefinitions) {
  return content.blocks.flatMap((b) =>
    b.container
      ? [
          {
            block: c.id + ":" + b.id,
            type: c.id + ":rw_storage_" + b.id,
            component: c.id + ":rw_storage_" + b.id,
            size: b.container.rows * 9,
            title: b.container.title ?? b.displayName ?? b.id,
          },
        ]
      : [],
  );
}
export function bedrockStorageResources(c: Config, content: ContentDefinitions, files: Files) {
  const plans = storagePlans(c, content);
  if (!plans.length) return;
  const bp = c.id + "_BP/",
    rp = c.id + "_RP/";
  const json = (path: string, data: object) => {
    files[path] = JSON.stringify(data, null, 2);
  };
  for (const p of plans) {
    const name = p.type.split(":")[1];
    json(bp + "entities/" + name + ".json", {
      format_version: "1.21.50",
      "minecraft:entity": {
        description: { identifier: p.type, is_spawnable: false, is_summonable: true },
        components: {
          "minecraft:inventory": {
            inventory_size: p.size,
            container_type: "container",
            private: true,
          },
          "minecraft:persistent": {},
          "minecraft:physics": { has_gravity: false, has_collision: false },
          "minecraft:collision_box": { width: 0, height: 0 },
          "minecraft:pushable": { is_pushable: false, is_pushable_by_piston: false },
          "minecraft:damage_sensor": { triggers: [{ cause: "all", deals_damage: false }] },
          "minecraft:health": { value: 1, max: 1 },
        },
      },
    });
    json(rp + "entity/" + name + ".entity.json", {
      format_version: "1.10.0",
      "minecraft:client_entity": {
        description: {
          identifier: p.type,
          materials: { default: "entity_alphatest" },
          textures: { default: "textures/entity/steve" },
          geometry: { default: "geometry." + c.id + ".storage_empty" },
          render_controllers: ["controller.render.default"],
        },
      },
    });
  }
  json(rp + "models/entity/rw_storage_empty.geo.json", {
    format_version: "1.12.0",
    "minecraft:geometry": [
      {
        description: {
          identifier: "geometry." + c.id + ".storage_empty",
          texture_width: 1,
          texture_height: 1,
          visible_bounds_width: 1,
          visible_bounds_height: 1,
          visible_bounds_offset: [0, 0, 0],
        },
        bones: [{ name: "root", pivot: [0, 0, 0] }],
      },
    ],
  });
  const manifestPath = bp + "manifest.json",
    manifest = JSON.parse(String(files[manifestPath]));
  manifest.dependencies ??= [];
  if (
    !manifest.dependencies.some(
      (dep: { module_name?: string }) => dep.module_name === "@minecraft/server-ui",
    )
  )
    manifest.dependencies.push({ module_name: "@minecraft/server-ui", version: "1.2.0" });
  json(manifestPath, manifest);
}

/** Entity-backed storage for the pinned 1.21.50 API, preserving native ItemStacks. */
export const bedrockStorageSource = `
function installStorage(world,system,plans,Form){
  const byBlock=new Map(plans.map(p=>[p.block,p])),locks=new Set(),players=new Set();
  const center=p=>({x:Math.floor(p.x)+.5,y:Math.floor(p.y)+.5,z:Math.floor(p.z)+.5});
  const blockPos=p=>({x:Math.floor(p.x),y:Math.floor(p.y),z:Math.floor(p.z)});
  const identity=(dimension,pos)=>dimension.id+':'+pos.x+','+pos.y+','+pos.z;
  const nativeInventory=e=>e.getComponent('minecraft:inventory')?.container;
  function findStorage(dimension,pos,plan,create=false){
    const location=center(pos);const existing=dimension.getEntities({type:plan.type,location,maxDistance:.3})[0];
    if(existing||!create)return existing;
    return dimension.spawnEntity(plan.type,location);
  }
  function resolve(dimension,pos){
    const block=dimension.getBlock(pos);if(!block)return undefined;
    const plan=byBlock.get(block.typeId);
    if(!plan)return block.getComponent('minecraft:inventory')?.container;
    return nativeInventory(findStorage(dimension,pos,plan,true));
  }
  function spill(entity){
    const inventory=nativeInventory(entity);if(!inventory)return;
    for(let slot=0;slot<inventory.size;slot++){
      const stack=inventory.getItem(slot);if(!stack)continue;
      // Spawn before clearing; a failed spawn leaves the item in its saved native inventory.
      const dropped=entity.dimension.spawnItem(stack,entity.location);try{inventory.setItem(slot,undefined);}catch(error){dropped.remove();throw error;}
    }
    entity.remove();
  }
  async function open(player,dimension,pos,plan){
    const key=identity(dimension,pos);if(locks.has(key)||players.has(player.id))return;
    locks.add(key);players.add(player.id);
    function valid(){const location=player.location;return player.dimension.id===dimension.id&&dimension.getBlock(pos)?.typeId===plan.block&&Math.hypot(location.x-pos.x,location.y-pos.y,location.z-pos.z)<=8;}
    try{
      if(!valid())return;
      const storage=findStorage(dimension,pos,plan,true),inventory=nativeInventory(storage),pInventory=nativeInventory(player);
      while(valid()&&storage.isValid()){
        const form=new Form().title(plan.title).body('Select a storage slot to exchange it with your selected hotbar slot, or deposit/withdraw a stack.');
        form.button('Deposit selected stack');
        for(let i=0;i<inventory.size;i++){const item=inventory.getItem(i);form.button((i+1)+'. '+(item?item.typeId+' × '+item.amount:'Empty'));}
        const answer=await form.show(player);if(answer.canceled||answer.selection===undefined||!valid()||!storage.isValid())break;
        if(answer.selection===0){const selected=player.selectedSlotIndex;if(pInventory.getItem(selected))pInventory.transferItem(selected,inventory);}
        else {const slot=answer.selection-1;if(slot<0||slot>=inventory.size)break;const selected=player.selectedSlotIndex;
          if(pInventory.getItem(selected))pInventory.swapItems(selected,slot,inventory);
          else if(inventory.getItem(slot))inventory.transferItem(slot,pInventory);
        }
      }
    }catch(error){console.warn('Rimeweave container: '+error);}
    finally{locks.delete(key);players.delete(player.id);}
  }
  if(plans.length){
    world.beforeEvents.worldInitialize.subscribe(e=>{for(const plan of plans)e.blockComponentRegistry.registerCustomComponent(plan.component,{
      onPlace(event){findStorage(event.block.dimension,event.block.location,plan,true);},
      onPlayerDestroy(event){const storage=findStorage(event.block.dimension,event.block.location,plan,false);if(storage)spill(storage);},
      onPlayerInteract(event){if(event.player){const dimension=event.block.dimension,pos=blockPos(event.block.location);system.run(()=>open(event.player,dimension,pos,plan));}}
    });});
    // Native entity inventories survive saves; reconcile broken/replaced hosts only in loaded chunks.
    system.runInterval(()=>{for(const name of ['overworld','nether','the_end']){const dimension=world.getDimension(name);for(const plan of plans)for(const entity of dimension.getEntities({type:plan.type})){
      try{const block=dimension.getBlock(blockPos(entity.location));if(block&&block.typeId!==plan.block)spill(entity);}catch(error){console.warn('Rimeweave storage cleanup: '+error);}
    }}},20);
  }
  return resolve;
}
`;
