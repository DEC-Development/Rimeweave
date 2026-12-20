import { bedrockCreative } from "./creative.mts";
import { stationTag,smithingTags } from "../../compiler/recipes/validate.mts";
import { bedrockStorageSource } from "./legacy-storage.mts";
import { bedrockStorageResources,storagePlans,bedrockContainerTitle,legacyStorageIcons } from "./storage.mts";
import { nativeBlockEntities,bedrockVersion } from "./version.mts";
import { containerSize, isStandardContainerScreen } from "../../compiler/ui/container.mts";
import { toolProfile, maxDurability, repairIngredients } from "../../compiler/tools/tool-profile.mts";
import { bedrockWearPlans, bedrockWearSource } from "./tool-runtime.mts";
import { bedrockProjectileEntities, bedrockRangedComponents } from "./projectiles.mts";
import { itemAttachable } from "./item-model.mts";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import { loadItemGeometry } from "../../compiler/models/item-geometry.mts";

export function bedrockContent(c: Config, content: ContentDefinitions, files: Files) {
  const bp = c.id + "_BP";
  const rp = c.id + "_RP";
  const creative = bedrockCreative(c, content.creativePlan, files);
  const modern=nativeBlockEntities(c);
  const json = (path: string, data: object) => {
    files[path] = JSON.stringify(data, null, 2);
  };
  bedrockProjectileEntities(c,content,files);
  const terrain: Record<string, object> = {},
    icons: Record<string, object> = {};
  bedrockStorageResources(c,content,files);
  for (const block of content.blocks) {
    const identifier = c.id + ":" + block.id,
      alias = c.id + "_" + block.id;
    terrain[alias] = { textures: block.texture.replace(/\.png$/, "") };
    const components: Record<string, unknown> = {
      "minecraft:display_name": block.displayName ?? block.id,
      "minecraft:geometry": block.model?loadItemGeometry(c,block.model).description.identifier:"minecraft:geometry.full_block",
      "minecraft:material_instances": { "*": { texture: alias, render_method: "opaque" } },
      "minecraft:destructible_by_mining": { [bedrockVersion(c)==="1.26.70"?"base_time_to_destroy":"seconds_to_destroy"]: block.destroyTime ?? 1 },
      "minecraft:destructible_by_explosion": {
        explosion_resistance: block.explosionResistance ?? block.destroyTime ?? 1,
      },
      "minecraft:light_emission": block.light ?? 0,
      "minecraft:loot": "loot_tables/blocks/" + block.id + ".json",
    };
    const box=(box:import("../../../sdk/block.mts").BlockBox)=>({origin:[box.from[0]-8,box.from[1],box.from[2]-8],size:box.to.map((value,i)=>value-box.from[i])});
    if(block.collision!==undefined)components["minecraft:collision_box"]=block.collision===false?false:box(block.collision);
    if(block.selection)components["minecraft:selection_box"]=box(block.selection);
    if(block.redstone||block.variants?.some(variant=>variant.redstone))components["minecraft:redstone_producer"]={power:block.redstone?.output??0};
    if(block.events?.onRandomTick)components["minecraft:random_ticking"]={};
    if(block.tickInterval)components["minecraft:tick"]={interval_range:[block.tickInterval,block.tickInterval],looping:true};
    if (block.events?.onPlace || block.events?.onInteract || block.events?.onRandomTick || block.events?.onTick)
      components["minecraft:custom_components"] = [c.id + ":rw_block_" + block.id];
    const permutations=block.variants?.map((variant,index)=>{
      const textureAlias=alias+"_variant_"+index;
      const overrides:Record<string,unknown>={};
      if(variant.texture){terrain[textureAlias]={textures:variant.texture.replace(/\.png$/, "")};overrides["minecraft:material_instances"]={"*":{texture:textureAlias,render_method:"opaque"}};}
      if(variant.model!==undefined)overrides["minecraft:geometry"]=variant.model?loadItemGeometry(c,variant.model).description.identifier:"minecraft:geometry.full_block";
      if(variant.light!==undefined)overrides["minecraft:light_emission"]=variant.light;
      if(variant.collision!==undefined)overrides["minecraft:collision_box"]=variant.collision===false?false:box(variant.collision);
      if(variant.selection)overrides["minecraft:selection_box"]=box(variant.selection);
      if(variant.redstone)overrides["minecraft:redstone_producer"]={power:variant.redstone.output};
      return {condition:Object.entries(variant.when).map(([key,value])=>`query.block_state('${c.id}:${key}') == ${typeof value==="string"?`'${value}'`:Number(value)}`).join(" && "),components:overrides};
    });
    if(block.craftingTable)components["minecraft:crafting_table"]={table_name:block.craftingTable.title,crafting_tags:[stationTag(c.id,block.id)]};
    if(block.container||block.blockEntity){
      if(!modern||c.mode==="runtime")components["minecraft:custom_components"]=[...((components["minecraft:custom_components"]??[]) as string[]),c.id+":rw_storage_"+block.id];
      if(modern)components["minecraft:block_entity"]={dynamic_properties:true,...(block.container?{container:{slot_count:containerSize(block),show_ui_on_interaction:!block.container.screen?.render,title:!isStandardContainerScreen(block)?bedrockContainerTitle(c.id,block.id,block.container.title??block.displayName??block.id):block.container.title??block.displayName??block.id}}:{})};
    }
    if(modern&&components["minecraft:custom_components"]){for(const component of components["minecraft:custom_components"] as string[])components[component]={};delete components["minecraft:custom_components"];}
    json(bp + "/blocks/" + block.id + ".json", {
      format_version:modern?bedrockVersion(c):block.redstone||block.variants?.some(variant=>variant.redstone)?"1.21.120":creative.format(block),
      "minecraft:block": {
        description: { identifier, ...creative.menu(block, "construction", true),...(block.states?{states:Object.fromEntries(Object.entries(block.states).map(([key,values])=>[c.id+":"+key,values]))}:{}) },
        components,
        ...(permutations?.length?{permutations}:{}),
      },
    });
    if(!block.loot)json(bp + "/loot_tables/blocks/" + block.id + ".json", {
      pools:
        block.dropsSelf === false
          ? []
          : [{ rolls: 1, entries: [{ type: "item", name: identifier, weight: 1 }] }],
    });
  }
  for (const item of content.items) {
    const tool=toolProfile(item), durability=maxDurability(item),repair=repairIngredients(item);
    const identifier = c.id + ":" + item.id,
      alias = c.id + "_" + item.id;
    icons[alias] = { textures: item.texture.replace(/\.png$/, "") };
    const components: Record<string, unknown> = {
      "minecraft:display_name": { value: item.displayName ?? item.id },
      "minecraft:icon": { textures: { default: alias } },
      "minecraft:max_stack_size": item.maxStackSize ?? (durability || item.equipment ? 1 : 64),
      "minecraft:hand_equipped": item.handEquipped ?? !!(tool||item.ranged),
    };
    if (durability) components["minecraft:durability"] = { max_durability: durability,...(tool?{damage_chance:{min:100,max:100}}:{}) };
    if(item.allowOffhand)components["minecraft:allow_off_hand"]=true;
    if(tool) {
      if(tool.attackDamage>1)components["minecraft:damage"]={value:tool.attackDamage-1};
      const tierTag=tool.tier==="wood"?"wooden":tool.tier==="gold"?"golden":tool.tier;
      const tags=["minecraft:is_"+tool.kind,"minecraft:is_tool","minecraft:"+tierTag+"_tier",...(tool.kind==="sword"?[]:["minecraft:digger"])];
      if(tool.kind==="sword")components["minecraft:can_destroy_in_creative"]=false;
      components["minecraft:tags"]={tags};
      components["minecraft:digger"]={use_efficiency:true,destroy_speeds:[{block:{tags:"q.any_tag('minecraft:is_"+tool.kind+"_item_destructible')"},speed:tool.miningSpeed}]};
      components["minecraft:enchantable"]={slot:tool.kind,value:tool.enchantability};
    }
    if(durability&&repair.length)components["minecraft:repairable"]={repair_items:[{items:repair,repair_amount:Math.max(1,Math.floor(durability/4))}]};
    const duration = item.use?.durationTicks ?? (item.food ? 32 : 0);
    if (duration > 0) {
      components["minecraft:use_modifiers"] = {
        use_duration: duration / 20,
        movement_modifier: 0.2,
      };
      components["minecraft:use_animation"] = item.use?.animation ?? (item.food ? "eat" : "none");
    }
    if (item.use?.cooldownTicks)
      components["minecraft:cooldown"] = { category: alias, duration: item.use.cooldownTicks / 20 };
    if (item.food)
      components["minecraft:food"] = {
        nutrition: item.food.nutrition,
        saturation_modifier: item.food.saturationModifier ?? 0.6,
        can_always_eat: item.food.alwaysEdible ?? false,
        ...(item.food.convertsTo ? { using_converts_to: item.food.convertsTo } : {}),
      };
    if (item.equipment) {
      const gear = item.equipment;
      if (gear.slot === "offhand") components["minecraft:allow_off_hand"] = true;
      else {
        components["minecraft:wearable"] = {
          slot: "slot.armor." + gear.slot,
          protection: gear.protection,
        };
        if (gear.enchantability !== undefined)
          components["minecraft:enchantable"] = {
            slot: gear.slot === "chest" ? "armor_torso" : "armor_" + gear.slot,
            value: gear.enchantability,
          };
      }
    }
    const smithing=smithingTags(c,content,item.id);if(smithing.length)components["minecraft:tags"]={tags:[...new Set([...((components["minecraft:tags"] as {tags:string[]}|undefined)?.tags??[]),...smithing])]};
    bedrockRangedComponents(c,item,components);
    itemAttachable(c, item, rp, files);
    if (
      item.events?.onUse ||
      item.events?.onUseOnBlock ||
      item.events?.onHitEntity ||
      item.events?.onMineBlock ||
      item.events?.onConsume ||
      item.food?.effects?.length ||
      item.events?.onUseComplete
    )
      components["minecraft:custom_components"] = [c.id + ":rw_item_" + item.id];
    if(tool){
      const componentsList=(components["minecraft:custom_components"]??[]) as string[];
      componentsList.push(c.id+":rw_wear_"+item.id);
      components["minecraft:custom_components"]=componentsList;
    }
    json(bp + "/items/" + item.id + ".json", {
      format_version: creative.format(item),
      "minecraft:item": {
        description: {
          identifier,
          ...creative.menu(item, item.equipment || tool || item.ranged ? "equipment" : item.food ? "nature" : "items"),
        },
        components,
      },
    });
  }
  if(c.mode!=="runtime"){
    const storage=storagePlans(c,content);if(!modern&&storage.length){const path=bp+"/scripts/main.js",form=storage.some(p=>p.container);files[path]=String(files[path])+(form?"\nimport { ActionFormData } from '@minecraft/server-ui';\nimport { StructureSaveMode } from '@minecraft/server';\n":"\n")+bedrockStorageSource()+"\ninstallStorage(world,system,"+JSON.stringify(storage)+","+(form?"ActionFormData":"undefined")+",undefined,"+JSON.stringify(legacyStorageIcons(c,content))+");";}
    const plans=bedrockWearPlans(c,content);
    if(plans.length){
      const path=bp+"/scripts/main.js";
      files[path]=String(files[path])+"\n"+bedrockWearSource+"\ninstallToolWear(world,"+JSON.stringify(plans)+",()=>{});";
    }
  }
  if (content.blocks.length)
    json(rp + "/textures/terrain_texture.json", {
      resource_pack_name: c.id,
      texture_name: "atlas.terrain",
      padding: 8,
      num_mip_levels: 4,
      texture_data: terrain,
    });
  if (content.items.length)
    json(rp + "/textures/item_texture.json", {
      resource_pack_name: c.id,
      texture_name: "atlas.items",
      texture_data: icons,
    });
}
