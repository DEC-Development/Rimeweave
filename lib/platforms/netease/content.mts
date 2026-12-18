import { itemAttachable } from "../bedrock/item-model.mts";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";

/** NetEase's stable resource and behavior formats use different registries from international Bedrock. */
export function neteaseContent(c: Config, content: ContentDefinitions, files: Files) {
  const json = (path: string, data: object) => {
    files[path] = JSON.stringify(data, null, 2);
  };
  const terrain: Record<string, object> = {},
    icons: Record<string, object> = {},
    blocks: Record<string, unknown> = { format_version: [1, 1, 0] };
  const names: string[] = [];
  for (const block of content.blocks) {
    const identifier = c.id + ":" + block.id,
      alias = c.id + "_" + block.id;
    terrain[alias] = { textures: block.texture.replace(/\.png$/, "") };
    blocks[identifier] = { textures: alias, sound: "stone" };
    names.push("tile." + identifier + ".name=" + (block.displayName ?? block.id));
    json("behavior_pack/netease_blocks/" + alias + ".json", {
      format_version: "1.19.50",
      "minecraft:block": {
        description: { identifier, menu_category: { category: "construction" } },
        components: {
          "minecraft:destructible_by_mining": { seconds_to_destroy: block.destroyTime ?? 1 },
          "minecraft:destructible_by_explosion": {
            explosion_resistance: block.explosionResistance ?? block.destroyTime ?? 1,
          },
          "minecraft:light_emission": block.light ?? 0,
          "minecraft:light_dampening": 15,
          "minecraft:loot": "loot_tables/blocks/" + block.id + ".json",
        },
      },
    });
    json("behavior_pack/loot_tables/blocks/" + block.id + ".json", {
      pools:
        block.dropsSelf === false
          ? []
          : [{ rolls: 1, entries: [{ type: "item", name: identifier, weight: 1 }] }],
    });
  }
  for (const item of content.items) {
    const identifier = c.id + ":" + item.id,
      alias = c.id + "_" + item.id;
    icons[alias] = { textures: item.texture.replace(/\.png$/, "") };
    names.push("item." + identifier + ".name=" + (item.displayName ?? item.id));
    const gear = item.equipment,
      armor = gear && gear.slot !== "offhand" ? gear : undefined;
    const duration = item.use?.durationTicks ?? (item.food ? 32 : 0);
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
      "minecraft:max_stack_size": item.maxStackSize ?? (item.durability || gear ? 1 : 64),
      "minecraft:hand_equipped": item.handEquipped ?? false,
      ...(item.durability ? { "minecraft:max_damage": item.durability } : {}),
    };
    if (duration) components["minecraft:use_duration"] = duration;
    if (item.food) {
      components["minecraft:tags"] = { tags: ["minecraft:is_food"] };
      components["minecraft:food"] = {
        nutrition: item.food.nutrition,
        saturation_modifier: saturationNames[item.food.saturationModifier ?? 0.6],
        can_always_eat: item.food.alwaysEdible ?? false,
        ...(item.food.convertsTo ? { using_converts_to: item.food.convertsTo } : {}),
        ...(item.use?.cooldownTicks
          ? { cooldown_type: alias, cooldown_time: item.use.cooldownTicks / 20 }
          : {}),
      };
    } else if (item.use?.cooldownTicks)
      components["netease:cooldown"] = { category: alias, duration: item.use.cooldownTicks };
    if (armor)
      components["netease:armor"] = {
        defense: armor.protection,
        enchantment: armor.enchantability ?? 0,
        armor_slot: slots[armor.slot],
        toughness: armor.toughness ?? 0,
        knockback_resistance: armor.knockbackResistance ?? 0,
      };
    else if (gear?.slot === "offhand") components["netease:allow_offhand"] = { value: true };
    itemAttachable(c, item, "resource_pack", files);
    json("behavior_pack/netease_items_beh/" + alias + ".json", {
      format_version: "1.10",
      "minecraft:item": {
        description: {
          identifier,
          category: gear ? "equipment" : item.food ? "nature" : "items",
          ...(armor ? { custom_item_type: "armor" } : {}),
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
          ...(duration
            ? { "minecraft:use_animation": item.use?.animation ?? (item.food ? "eat" : "none") }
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
  for (const locale of ["zh_CN", "en_US"])
    if (names.length) files["resource_pack/texts/" + locale + ".lang"] = names.join("\n") + "\n";
}
