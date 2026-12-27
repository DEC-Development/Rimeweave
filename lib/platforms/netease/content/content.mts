import { neteaseCreative } from "./creative.mts";
import { neteaseStorageScreen } from "../ui/storage.mts";
import { neteaseStatusResources } from "./status.mts";
import { containerSize, containerMarker } from "../../../compiler/ui/container.mts";
import { stationTag,smithingTags } from "../../../compiler/recipes/validate.mts";
import { toolProfile, maxDurability } from "../../../compiler/tools/tool-profile.mts";
import { bedrockProjectileEntities } from "../../bedrock/content/projectiles.mts";
import { chargeTicks, maxUseTicks } from "../../../compiler/items/projectiles.mts";
import { itemAttachable } from "../../bedrock/content/item-model.mts";
import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import { neteaseBlock } from "./blocks.mts";

/** NetEase's stable resource and behavior formats use different registries from international Bedrock. */
export function neteaseContent(c: Config, content: ContentDefinitions, files: Files) {
  bedrockProjectileEntities(c,content,files,true);
  const json = (path: string, data: object) => {
    files[path] = JSON.stringify(data, null, 2);
  };
  const terrain: Record<string, object> = {},
    icons: Record<string, object> = {},
    blocks: Record<string, unknown> = { format_version: [1, 1, 0] };
  const names: string[] = [];
  const category = neteaseCreative(c.id, content.creativePlan, names, files);
  for (const block of content.blocks) {
    const identifier = c.id + ":" + block.id,
      alias = c.id + "_" + block.id;
    const { components, permutations, resource, states } = neteaseBlock(c, block, alias, terrain, files);
    blocks[identifier] = resource;
    names.push("tile." + identifier + ".name=" + (block.displayName ?? block.id));
    json("behavior_pack/netease_blocks/" + alias + ".json", {
      format_version: "1.19.50",
      "minecraft:block": {
        description: {
          identifier,
          ...(block.creative !== undefined || content.creativePlan?.byId.has(block.id)
            ? {category: category(block, "construction")}
            : {menu_category: {category:"construction"}, ...(block.container ? {category:"construction"} : {})}),
          ...(block.container ? {base_block:"netease_container"} : {}),
          ...(states ? { states } : {}),
        },
        components: {
          ...components,
          ...(block.blockEntity&&!block.container?{"netease:block_entity":{tick:false}}:{}),
          ...(block.container?{"netease:block_container":{custom_description:block.container.screen?containerMarker(c.id,block.id):block.container.title??block.displayName??block.id,screen_name:neteaseStorageScreen(c,block.container.rows,block.container.screen?block.id:undefined),container_size:containerSize(block)}}:{}),
          ...(block.craftingTable?{"netease:block_crafting_table":{custom_description:block.craftingTable.title,crafting_tags:[stationTag(c.id,block.id)]}}:{}),
        },
        ...(permutations.length ? { permutations } : {}),
      },
    });
    if(!block.loot)json("behavior_pack/loot_tables/blocks/" + block.id + ".json", {
      pools:
        block.dropsSelf === false
          ? []
          : [{ rolls: 1, entries: [{ type: "item", name: identifier, weight: 1 }] }],
    });
  }
  for (const item of content.items) {
    const tool=toolProfile(item),durability=maxDurability(item);
    const identifier = c.id + ":" + item.id,
      alias = c.id + "_" + item.id;
    icons[alias] = { textures: item.texture.replace(/\.png$/, "") };
    names.push("item." + identifier + ".name=" + (item.displayName ?? item.id));
    const gear = item.equipment,
      armor = gear && gear.slot !== "offhand" ? gear : undefined;
    const charged=chargeTicks(item)>0;
    const duration = charged?maxUseTicks:item.use?.durationTicks ?? (item.food ? 32 : 0);
    const saturationNames: Record<number, string> = {
      0.1: "poor",
      0.3: "low",
      0.6: "normal",
      0.8: "good",
      1: "max",
      1.2: "supernatural",
    };
    const slots = { head: 0, chest: 1, legs: 2, feet: 3 };
    const components: Record<string, unknown> = {
      "minecraft:max_stack_size": item.maxStackSize ?? (durability || gear || tool ? 1 : 64),
      "minecraft:hand_equipped": item.handEquipped ?? !!(tool||item.ranged),
      ...(durability ? { "minecraft:max_damage": durability } : {}),
    };
    if(item.allowOffhand)components["netease:allow_offhand"]={value:true};
    if(tool) components["netease:weapon"]={type:tool.kind==="axe"?"hatchet":tool.kind,level:tool.level,speed:tool.miningSpeed,attack_damage:tool.attackDamage,enchantment:tool.enchantability};
    if(item.throwable&&!charged)components["netease:projectile"]=c.id+":"+item.projectile;
    if (duration) components["minecraft:use_duration"] = duration;
    const cooldownCategory = item.cooldownCategory ?? alias;
    const cooldownTicks = item.use?.cooldownTicks;
    if (item.fuelTicks !== undefined) components["minecraft:fuel"] = { duration: item.fuelTicks / 20 };
    if (item.blockPlacer) components["minecraft:block_placer"] = { block: item.blockPlacer };
    if (item.entityPlacer) {
      const { entity, useOn, dispenseOn } = item.entityPlacer;
      components["minecraft:entity_placer"] = {
        entity,
        ...(useOn ? { use_on: useOn } : {}),
        ...(dispenseOn ? { dispense_on: dispenseOn } : {}),
      };
    }
    if (item.food) {
      components["minecraft:food"] = {
        nutrition: item.food.nutrition,
        saturation_modifier: saturationNames[item.food.saturationModifier ?? 0.6],
        can_always_eat: item.food.alwaysEdible ?? false,
        ...(item.food.convertsTo ? { using_converts_to: item.food.convertsTo } : {}),
        ...(cooldownTicks ? { cooldown_type: cooldownCategory, cooldown_time: cooldownTicks / 20 } : {}),
      };
    } else if (cooldownTicks) {
      components["netease:cooldown"] = { category: cooldownCategory, duration: cooldownTicks };
    }
    if (armor)
      components["netease:armor"] = {
        defense: armor.protection,
        enchantment: armor.enchantability ?? 0,
        armor_slot: slots[armor.slot],
        toughness: armor.toughness ?? 0,
        knockback_resistance: armor.knockbackResistance ?? 0,
      };
    else if (gear?.slot === "offhand") components["netease:allow_offhand"] = { value: true };
    const tags = new Set([
      ...(item.tags ?? []),
      ...(item.food ? ["minecraft:is_food"] : []),
      ...smithingTags(c, content, item.id),
    ]);
    if (tags.size) components["minecraft:tags"] = { tags: [...tags] };
    itemAttachable(c, item, "resource_pack", files);
    json("behavior_pack/netease_items_beh/" + alias + ".json", {
      format_version: "1.10",
      "minecraft:item": {
        description: {
          identifier,
          category: category(item, gear || tool || item.ranged ? "equipment" : item.food ? "nature" : "items"),
          ...(armor ? { custom_item_type: "armor" } : tool ? {custom_item_type:"weapon"} : charged?{custom_item_type:"ranged_weapon"}:item.throwable?{custom_item_type:"projectile_item"}:{}),
        },
        components,
      },
    });
    json("resource_pack/netease_items_res/" + alias + ".json", {
      format_version: "1.10",
      "minecraft:item": {
        description: { identifier },
        components: {
          "minecraft:icon": alias,
          ...(item.glint !== undefined ? { "minecraft:foil": item.glint } : {}),
          ...(duration || item.use?.animation !== undefined
            ? { "minecraft:use_animation": charged?"bow":item.use?.animation ?? (item.food ? "eat" : "none") }
            : {}),
        },
      },
    });
  }
  if (content.blocks.length) {
    json("resource_pack/blocks.json", blocks);
    json("resource_pack/textures/terrain_texture.json", {
      resource_pack_name: c.id,
      texture_name: "atlas.terrain",
      padding: 8,
      num_mip_levels: 4,
      texture_data: terrain,
    });
  }
  if (content.items.length)
    json("resource_pack/textures/item_texture.json", {
      resource_pack_name: c.id,
      texture_name: "atlas.items",
      texture_data: icons,
    });
  neteaseStatusResources(c,content,files,names);
  for (const locale of ["zh_CN", "en_US"])
    if (names.length) files["resource_pack/texts/" + locale + ".lang"] = names.join("\n") + "\n";
}
