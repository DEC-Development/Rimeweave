import { bedrockCatalogPlan, bedrockCreative, bedrockItemSection } from "../creative/creative.mts";
import { categories } from "../creative/creative-sections.mts";
import { stationTag,smithingTags } from "../../../compiler/recipes/validate.mts";
import { bedrockStorageSource } from "../storage/legacy-storage.mts";
import { bedrockStorageResources,storagePlans,bedrockContainerTitle,legacyStorageIcons } from "../storage/storage.mts";
import { bedrockBlockFormat, nativeBlockEntities } from "../version.mts";
import { containerSize, isStandardContainerScreen } from "../../../compiler/ui/container.mts";
import { toolProfile, maxDurability, repairIngredients } from "../../../compiler/tools/tool-profile.mts";
import { bedrockWearPlans, bedrockWearSource } from "./tool-runtime.mts";
import { bedrockProjectileEntities, bedrockRangedComponents } from "./projectiles.mts";
import { itemAttachable } from "./item-model.mts";
import { bedrockItemId } from "./vanilla-ids.mts";
import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import type { BlockBox } from "../../../../sdk/block.mts";
import { loadItemGeometry } from "../../../compiler/models/item-geometry.mts";

const renderMethods = { opaque: "opaque", cutout: "alpha_test", translucent: "blend" };
function box(shape: BlockBox) {
  return {
    origin: [shape.from[0] - 8, shape.from[1], shape.from[2] - 8],
    size: shape.to.map((value, i) => value - shape.from[i]),
  };
}

function placementFilter(face: "up" | "side", blocks?: readonly string[]) {
  const names = blocks?.map(id => id === "minecraft:grass_block" ? "minecraft:grass"
    : id === "minecraft:snow_block" ? "minecraft:snow" : id);
  const faces = face === "side" ? ["north", "south", "east", "west"] : [face];
  return { conditions: [{ allowed_faces: faces, ...(names?.length ? { block_filter: names } : {}) }] };
}

export function bedrockContent(c: Config, content: ContentDefinitions, files: Files) {
  const bp = c.id + "_BP";
  const rp = c.id + "_RP";
  const creative = bedrockCreative(c, bedrockCatalogPlan(c, content), files, content.blocks);
  const modern=nativeBlockEntities(c);
  const { version: blockFormat, miningTime, minMaxCollision } = bedrockBlockFormat(c);
  const collision = (shape: BlockBox | false) => {
    if (!shape) return false;
    if (shape.from.every(n => n === 0) && shape.to.every(n => n === 16)) return true;
    return minMaxCollision ? [{ min: shape.from, max: shape.to }] : box(shape);
  };
  const json = (path: string, data: object) => {
    files[path] = JSON.stringify(data, null, 2);
  };
  bedrockProjectileEntities(c,content,files);
  const terrain: Record<string, object> = {},
    icons: Record<string, object> = {};
  const nativeMaterials = (definitions: import("../../../../sdk/block.mts").BlockMaterials, prefix: string) => {
    const materials: Record<string, unknown> = {};
    let index = 0;
    for (const [face, definition] of Object.entries(definitions)) {
      if (typeof definition === "string") { materials[face] = definition; continue; }
      const texture = definition.textureKey ?? prefix + "_mat_" + index++;
      if (definition.texture) terrain[texture] = { textures: definition.texture.replace(/\.png$/, "") };
      materials[face] = { texture, ...(definition.opacity ? { render_method: renderMethods[definition.opacity] } : {}) };
    }
    return materials;
  };
  bedrockStorageResources(c,content,files);
  for (const block of content.blocks) {
    const identifier = c.id + ":" + block.id,
      alias = c.id + "_" + block.id;
    terrain[alias] = { textures: block.texture.replace(/\.png$/, "") };
    const components: Record<string, unknown> = {
      "minecraft:display_name": block.displayName ?? block.id,
      "minecraft:geometry": block.model?loadItemGeometry(c,block.model).description.identifier:"minecraft:geometry.full_block",
      "minecraft:material_instances": { "*": { texture: alias, render_method: renderMethods[block.opacity ?? (block.plant ? "cutout" : "opaque")] } },
      "minecraft:destructible_by_mining": { [miningTime]: block.destroyTime ?? 1 },

      "minecraft:loot": "loot_tables/blocks/" + block.id + ".json",
    };
    // Geometry and materials must occur together, even when one varies by state.
    if (block.materials === "variants" && block.mesh === "variants") {
      delete components["minecraft:material_instances"];
      delete components["minecraft:geometry"];
    }
    if (block.materials && block.materials !== "variants")
      components["minecraft:material_instances"] = nativeMaterials(block.materials, alias);
    if (block.mesh && block.mesh !== "variants") components["minecraft:geometry"] = "geometry." + block.mesh;
    if (block.support) components["minecraft:placement_filter"] = placementFilter(block.support.face, block.support.blocks);
    if (block.explosionResistance !== undefined)
      components["minecraft:destructible_by_explosion"] = { explosion_resistance: block.explosionResistance };
    if (block.light !== undefined) components["minecraft:light_emission"] = block.light;
    if (block.redstoneConductor !== undefined) components["minecraft:redstone_conductivity"] = {
      allows_wire_to_step_down: block.redstoneConductor, redstone_conductor: block.redstoneConductor,
    };
    if (block.pistonReaction) components["minecraft:movable"] = {
      movement_type: block.pistonReaction === "block" ? "immovable" : "popped",
    };
    if (block.mapColor !== undefined) components["minecraft:map_color"] = block.mapColor;
    if (block.lightDampening !== undefined) components["minecraft:light_dampening"] = block.lightDampening;
    // Shared friction is Java velocity retention; Bedrock uses the inverse value.
    if (block.friction !== undefined) components["minecraft:friction"] = Number((1 - block.friction).toFixed(6));
    if (block.flammability) components["minecraft:flammable"] = { catch_chance_modifier: block.flammability.spread, destroy_chance_modifier: block.flammability.burn };
    const tags = new Set(block.tags);
    if (block.preferredTool) tags.add("minecraft:is_" + block.preferredTool + "_item_destructible");
    if (modern && tags.size) components["minecraft:tags"] = [...tags];
    else for (const tag of tags) components["tag:" + tag] = {};
    if (block.collision !== undefined) components["minecraft:collision_box"] = collision(block.collision);
    if(block.selection)components["minecraft:selection_box"]=box(block.selection);
    if(block.redstone||block.variants?.some(variant=>variant.redstone))components["minecraft:redstone_producer"]={power:block.redstone?.output??0};
    if (!modern && block.events?.onRandomTick) components["minecraft:random_ticking"] = {};
    // A component subscribing to onTick is only valid on states with minecraft:tick.
    const tickComponent = c.id + ":rw_tick_" + block.id;
    if (block.tickInterval) {
      const baseRange = block.tickRanges?.find((rule) => Object.keys(rule.when).length === 0)?.range;
      if (baseRange || !block.tickRanges?.length) {
        components["minecraft:tick"] = { interval_range: baseRange ?? [block.tickInterval, block.tickInterval], looping: true };
        if (modern) components[tickComponent] = {};
      }
    }
    if (block.events?.onPlace || block.events?.onInteract || block.events?.onRandomTick || (!modern && block.events?.onTick))
      components["minecraft:custom_components"] = [c.id + ":rw_block_" + block.id];
    const condition = (when: import("../../../../sdk/block.mts").BlockVariant["when"]) =>
      Object.entries(when).filter(([, value]) => value !== undefined).map(([key, value]) =>
        "query.block_state('" + c.id + ":" + key + "') == " + (typeof value === "string" ? "'" + value + "'" : Number(value))
      ).join(" && ");
    const permutations=(block.variants ?? []).map((variant,index)=>{
      const textureAlias=alias+"_variant_"+index;
      const overrides:Record<string,unknown>={};
      if(variant.texture){terrain[textureAlias]={textures:variant.texture.replace(/\.png$/, "")};overrides["minecraft:material_instances"]={"*":{texture:textureAlias,render_method:renderMethods[block.opacity ?? (block.plant ? "cutout" : "opaque")]}};}
      if (variant.materials) overrides["minecraft:material_instances"] = nativeMaterials(variant.materials, textureAlias);
      if(variant.model!==undefined)overrides["minecraft:geometry"]=variant.model?loadItemGeometry(c,variant.model).description.identifier:"minecraft:geometry.full_block";
      if (variant.mesh) overrides["minecraft:geometry"] = "geometry." + variant.mesh;
      if(variant.light!==undefined)overrides["minecraft:light_emission"]=variant.light;
      if (variant.collision !== undefined) overrides["minecraft:collision_box"] = collision(variant.collision);
      if(variant.selection)overrides["minecraft:selection_box"]=box(variant.selection);
      if(variant.redstone)overrides["minecraft:redstone_producer"]={power:variant.redstone.output};
      if (variant.rotation) overrides["minecraft:transformation"] = { rotation: variant.rotation };
      if (variant.mapColor !== undefined) overrides["minecraft:map_color"] = variant.mapColor;
      if (variant.lightDampening !== undefined) overrides["minecraft:light_dampening"] = variant.lightDampening;
      if (variant.destroyTime !== undefined) overrides["minecraft:destructible_by_mining"] = {
        [miningTime]: variant.destroyTime,
      };
      if (variant.explosionResistance !== undefined) overrides["minecraft:destructible_by_explosion"] = { explosion_resistance: variant.explosionResistance };
      const tick = block.tickRanges?.find((rule) => Object.keys(rule.when).length > 0 &&
        Object.entries(rule.when).every(([key, value]) => variant.when[key] === value));
      if (tick) {
        overrides["minecraft:tick"] = { interval_range: tick.range, looping: true };
        if (modern && !components[tickComponent]) overrides[tickComponent] = {};
      }
      if (variant.drop === "none") {
        const empty = bp + "/loot_tables/rimeweave/empty_block.json";
        files[empty] ??= JSON.stringify({ pools: [] });
        overrides["minecraft:loot"] = "loot_tables/rimeweave/empty_block.json";
      } else if (variant.drop === "block")
        overrides["minecraft:loot"] = "loot_tables/blocks/" + block.id + ".json";
      else if (variant.loot)
        overrides["minecraft:loot"] = "loot_tables/rimeweave/" + variant.loot.id + ".json";
      return { condition: condition(variant.when), components: overrides };
    });
    if (block.support?.upper) {
      const { when, block: lower } = block.support.upper;
      permutations.push({ condition: condition(when), components: {
        "minecraft:placement_filter": placementFilter("up", [lower]),
      } });
    }
    if(block.craftingTable)components["minecraft:crafting_table"]={table_name:block.craftingTable.title,crafting_tags:[stationTag(c.id,block.id)]};
    if(block.container||block.blockEntity){
      if(!modern||c.mode==="runtime")components["minecraft:custom_components"]=[...((components["minecraft:custom_components"]??[]) as string[]),c.id+":rw_storage_"+block.id];
      if(modern)components["minecraft:block_entity"]={dynamic_properties:true,...(block.container?{container:{slot_count:containerSize(block),show_ui_on_interaction:!block.container.screen?.render,title:!isStandardContainerScreen(block)?bedrockContainerTitle(c.id,block.id,block.container.title??block.displayName??block.id):block.container.title??block.displayName??block.id}}:{})};
    }
    if(modern&&components["minecraft:custom_components"]){for(const component of components["minecraft:custom_components"] as string[])components[component]={};delete components["minecraft:custom_components"];}
    json(bp + "/blocks/" + block.id + ".json", {
      format_version: blockFormat ?? (block.redstone || block.variants?.some(variant => variant.redstone) ? "1.21.120" : creative.format(block)),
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
      "minecraft:max_stack_size": item.maxStackSize ?? (durability || item.equipment || tool ? 1 : 64),
      "minecraft:hand_equipped": item.handEquipped ?? !!(tool||item.ranged),
    };
    if (item.glint !== undefined) components["minecraft:glint"] = item.glint;
    if (item.hoverTextColor !== undefined) components["minecraft:hover_text_color"] = item.hoverTextColor;
    if (item.blockPlacer) components["minecraft:block_placer"] = { block: item.blockPlacer };
    if (item.entityPlacer) components["minecraft:entity_placer"] = {
      entity: item.entityPlacer.entity,
      ...(item.entityPlacer.useOn ? { use_on: item.entityPlacer.useOn } : {}),
      ...(item.entityPlacer.dispenseOn ? { dispense_on: item.entityPlacer.dispenseOn } : {}),
    };
    if (item.stackedByData !== undefined) components["minecraft:stacked_by_data"] = item.stackedByData;
    if (item.compostChance !== undefined)
      components["minecraft:compostable"] = { composting_chance: Math.round(item.compostChance * 100) };
    if (item.fuelTicks !== undefined) components["minecraft:fuel"] = { duration: item.fuelTicks / 20 };
    if (durability) components["minecraft:durability"] = { max_durability: durability,...(item.durabilityDamageChance === "default"?{}:item.durabilityDamageChance?{damage_chance:item.durabilityDamageChance}:tool?{damage_chance:{min:100,max:100}}:{}) };
    if(item.allowOffhand)components["minecraft:allow_off_hand"]=true;
    if(tool) {
      if(tool.attackDamage>1)components["minecraft:damage"]={value:tool.attackDamage-1};
      const tierTag=tool.tier==="wood"?"wooden":tool.tier==="gold"?"golden":tool.tier;
      const tags=["minecraft:is_"+tool.kind,"minecraft:is_tool","minecraft:"+tierTag+"_tier",...(tool.kind==="sword"?[]:["minecraft:digger"])];
      if(tool.kind==="sword")components["minecraft:can_destroy_in_creative"]=false;
      components["minecraft:tags"]={tags};
      // Bedrock digger entries require integral speeds even for fractional tool profiles.
      const overrides = Object.entries(tool.effectiveAgainst).map(([id, speed]) => ({
        block: bedrockItemId(id), speed: Math.round(speed),
      }));
      components["minecraft:digger"] = {
        use_efficiency: item.tool?.useEfficiency ?? true,
        destroy_speeds: [...overrides, {
          block: { tags: "q.any_tag('minecraft:is_" + tool.kind + "_item_destructible')" },
          speed: Math.round(tool.miningSpeed),
        }],
      };
      components["minecraft:enchantable"]={slot:tool.kind,value:tool.enchantability};
    }
    if (item.equipment && "knockbackResistance" in item.equipment && item.equipment.knockbackResistance !== undefined)
      components["minecraft:knockback_resistance"] = { protection: item.equipment.knockbackResistance };
    if (item.tool?.miningSpeed !== undefined) components["minecraft:mining_speed"] = item.tool.miningSpeed;
    if (item.canDestroyInCreative !== undefined) components["minecraft:can_destroy_in_creative"] = item.canDestroyInCreative;
    if(durability&&item.repair?.rates?.length)components["minecraft:repairable"]={repair_items:item.repair.rates.map(rule=>({items:rule.items,repair_amount:`context.other->query.remaining_durability + query.max_durability * ${rule.fraction}`}))};
    else if(durability&&repair.length)components["minecraft:repairable"]={repair_items:[{items:repair,repair_amount:Math.max(1,Math.floor(durability/4))}]};
    const duration = item.use?.durationTicks ?? (item.food ? 32 : 0);
    if (duration > 0) {
      components["minecraft:use_modifiers"] = {
        use_duration: duration / 20,
        ...(item.use?.movementModifier === "default" ? {} : { movement_modifier: item.use?.movementModifier ?? 0.2 }),
      };
      if (item.use?.animation !== undefined || item.food)
        components["minecraft:use_animation"] = item.use?.animation ?? (item.food ? "eat" : "none");
    } else if (item.use?.animation !== undefined) components["minecraft:use_animation"] = item.use.animation;
    if (item.use?.cooldownTicks)
      components["minecraft:cooldown"] = { category: item.cooldownCategory ?? alias, duration: item.use.cooldownTicks / 20 };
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
    // Explicit tags describe the intended native classification. Tool defaults only apply when omitted.
    if (item.tags) {
      if (item.tags.length) components["minecraft:tags"] = { tags: item.tags };
      else delete components["minecraft:tags"];
    }
    if (item.enchantable) components["minecraft:enchantable"] = item.enchantable;
    const smithing=smithingTags(c,content,item.id);if(smithing.length)components["minecraft:tags"]={tags:[...new Set([...((components["minecraft:tags"] as {tags:string[]}|undefined)?.tags??[]),...smithing])]};
    bedrockRangedComponents(c,item,components);
    itemAttachable(c, item, rp, files);
    if (
      item.events?.onUse ||
      (item.events?.onUseOnBlock && !item.blockPlacer && !item.entityPlacer) ||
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
          ...creative.menu(item, categories[bedrockItemSection(item, tool)]),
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
      files[path]=String(files[path])+"\n"+bedrockWearSource+"\ninstallToolWear(world,system,"+JSON.stringify(plans)+",()=>{});";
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
