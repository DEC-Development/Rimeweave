import { itemAttachable } from "./item-model.mts";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";

export function bedrockContent(c: Config, content: ContentDefinitions, files: Files) {
  const bp = c.id + "_BP";
  const rp = c.id + "_RP";
  const format_version = "1.21.50";
  const json = (path: string, data: object) => {
    files[path] = JSON.stringify(data, null, 2);
  };
  const terrain: Record<string, object> = {},
    icons: Record<string, object> = {};
  for (const block of content.blocks) {
    const identifier = c.id + ":" + block.id,
      alias = c.id + "_" + block.id;
    terrain[alias] = { textures: block.texture.replace(/\.png$/, "") };
    const components: Record<string, unknown> = {
      "minecraft:display_name": block.displayName ?? block.id,
      "minecraft:geometry": "minecraft:geometry.full_block",
      "minecraft:material_instances": { "*": { texture: alias, render_method: "opaque" } },
      "minecraft:destructible_by_mining": { seconds_to_destroy: block.destroyTime ?? 1 },
      "minecraft:destructible_by_explosion": {
        explosion_resistance: block.explosionResistance ?? block.destroyTime ?? 1,
      },
      "minecraft:light_emission": block.light ?? 0,
      "minecraft:loot": "loot_tables/blocks/" + block.id + ".json",
    };
    if (block.events?.onPlace || block.events?.onInteract)
      components["minecraft:custom_components"] = [c.id + ":rw_block_" + block.id];
    json(bp + "/blocks/" + block.id + ".json", {
      format_version,
      "minecraft:block": {
        description: { identifier, menu_category: { category: "construction" } },
        components,
      },
    });
    json(bp + "/loot_tables/blocks/" + block.id + ".json", {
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
    const components: Record<string, unknown> = {
      "minecraft:display_name": { value: item.displayName ?? item.id },
      "minecraft:icon": { textures: { default: alias } },
      "minecraft:max_stack_size": item.maxStackSize ?? (item.durability || item.equipment ? 1 : 64),
      "minecraft:hand_equipped": item.handEquipped ?? false,
    };
    if (item.durability) components["minecraft:durability"] = { max_durability: item.durability };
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
    itemAttachable(c, item, rp, files);
    if (
      item.events?.onUse ||
      item.events?.onUseOnBlock ||
      item.events?.onHitEntity ||
      item.events?.onMineBlock ||
      item.events?.onConsume ||
      item.events?.onUseComplete
    )
      components["minecraft:custom_components"] = [c.id + ":rw_item_" + item.id];
    json(bp + "/items/" + item.id + ".json", {
      format_version,
      "minecraft:item": {
        description: {
          identifier,
          menu_category: {
            category: item.equipment ? "equipment" : item.food ? "nature" : "items",
          },
        },
        components,
      },
    });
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
