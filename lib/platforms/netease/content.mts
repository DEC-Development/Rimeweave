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
    json("behavior_pack/netease_items_beh/" + alias + ".json", {
      format_version: "1.10",
      "minecraft:item": {
        description: { identifier, category: "items" },
        components: {
          "minecraft:max_stack_size": item.maxStackSize ?? (item.durability ? 1 : 64),
          "minecraft:hand_equipped": item.handEquipped ?? false,
          ...(item.durability ? { "minecraft:max_damage": item.durability } : {}),
        },
      },
    });
    json("resource_pack/netease_items_res/" + alias + ".json", {
      format_version: "1.10",
      "minecraft:item": {
        description: { identifier },
        components: { "minecraft:icon": alias },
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
