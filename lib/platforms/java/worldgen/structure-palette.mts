import { type Compound, str, obj, compound, text } from "../../structures/nbt-tags.mts";
import { dyes } from "./structure-items.mts";

const vanillaNames: Record<string, string> = {
  grass: "grass_block", snow: "snow_block", snow_layer: "snow", flowing_water: "water", flowing_lava: "lava",
  lit_furnace: "furnace", lit_smoker: "smoker", lit_blast_furnace: "blast_furnace", lit_redstone_ore: "redstone_ore",
  wooden_door: "oak_door", trapdoor: "oak_trapdoor", fence_gate: "oak_fence_gate", wooden_button: "oak_button",
  wooden_pressure_plate: "oak_pressure_plate", standing_sign: "oak_sign", wall_sign: "oak_wall_sign",
  stonebrick: "stone_bricks", stone_stairs: "cobblestone_stairs", stone_block_slab: "smooth_stone_slab",
  double_stone_block_slab: "smooth_stone_slab", wooden_slab: "oak_slab", double_wooden_slab: "oak_slab",
  trip_wire: "tripwire", red_nether_brick: "red_nether_bricks",
  mob_spawner: "spawner", web: "cobweb", yellow_flower: "dandelion",
  deadbush: "dead_bush", reeds: "sugar_cane", waterlily: "lily_pad", noteblock: "note_block",
  undyed_shulker_box: "shulker_box", bed: "red_bed", grass_path: "dirt_path",
  brick_block: "bricks", end_bricks: "end_stone_bricks", melon_block: "melon", slime: "slime_block",
  portal: "nether_portal", golden_rail: "powered_rail", invisible_bedrock: "barrier",
  moving_block: "moving_piston", lit_pumpkin: "jack_o_lantern", double_plant: "sunflower",
  dirt_with_roots: "rooted_dirt", magma: "magma_block", nether_brick: "nether_bricks", darkoak_wall_sign: "dark_oak_wall_sign",
  stonecutter_block: "stonecutter", normal_stone_stairs: "stone_stairs", normal_stone_slab: "stone_slab",
  end_brick_stairs: "end_stone_brick_stairs", hardened_clay: "terracotta",
  powered_repeater: "repeater", unpowered_repeater: "repeater", unlit_redstone_torch: "redstone_torch",
  daylight_detector_inverted: "daylight_detector", piston_arm_collision: "piston_head", sticky_piston_arm_collision: "piston_head",
};
const slabMaterials: Record<string, string> = { brick: "brick", wood: "petrified_oak", stone: "smooth_stone" };
const wallMaterials: Record<string, string> = { end_brick: "end_stone_brick" };
const railShapes = ["north_south", "east_west", "ascending_east", "ascending_west", "ascending_north", "ascending_south", "south_east", "south_west", "north_west", "north_east"];
const faces = ["down", "up", "north", "south", "west", "east"];
export const horizontal = ["south", "west", "north", "east"];
const boolean = (value: string) => value === "1" || value === "true" ? "true" : "false";

export function paletteEntry(entry: Compound, waterlogged: boolean, entity?: Compound): Compound {
  let name = text(entry.name);
  const states = Object.fromEntries(Object.entries(compound(entry.states)).map(([key, tag]) =>
    [key.replace(/^minecraft:/, ""), String(tag.value)]));
  const properties: Record<string, string> = {};
  if (name.startsWith("minecraft:")) {
    const original = name.slice(10);
    let block = vanillaNames[original] ?? original;
    if (original === "stone") block = ({ stone: "stone", granite_smooth: "polished_granite", diorite_smooth: "polished_diorite", andesite_smooth: "polished_andesite" } as Record<string, string>)[states.stone_type] ?? states.stone_type ?? block;
    if (original === "dirt" && states.dirt_type === "coarse") block = "coarse_dirt";
    if (original === "stonebrick") block = ({ mossy: "mossy_stone_bricks", cracked: "cracked_stone_bricks", chiseled: "chiseled_stone_bricks" } as Record<string, string>)[states.stone_brick_type] ?? block;
    if (["planks", "log", "log2", "leaves", "leaves2", "wood", "wooden_slab", "double_wooden_slab", "sapling", "fence"].includes(original)) {
      const wood = states.wood_type ?? states.old_log_type ?? states.new_log_type ?? states.old_leaf_type ?? states.new_leaf_type ?? states.sapling_type ?? "oak";
      block = wood + "_" + (original.endsWith("slab") ? "slab" : original.replace(/2$/, ""));
    }
    if (["wool", "carpet", "concrete", "concrete_powder", "stained_glass", "stained_glass_pane", "stained_hardened_clay"].includes(original))
      block = (states.color === "silver" ? "light_gray" : states.color ?? "white") + "_" + (original === "stained_hardened_clay" ? "terracotta" : original);
    const legacySlab = states.stone_slab_type ?? states.stone_slab_type_2 ?? states.stone_slab_type_3 ?? states.stone_slab_type_4;
    if (legacySlab) block = (slabMaterials[legacySlab] ?? legacySlab) + "_slab";
    if (states.wall_block_type) block = (wallMaterials[states.wall_block_type] ?? states.wall_block_type) + "_wall";
    if (original === "wood" && boolean(states.stripped_bit) === "true") block = "stripped_" + block;
    if (original === "prismarine") block = ({ dark: "dark_prismarine", bricks: "prismarine_bricks" } as Record<string, string>)[states.prismarine_block_type] ?? block;
    if (original === "sandstone") block = ({ smooth: "smooth_sandstone", cut: "cut_sandstone", heiroglyphs: "chiseled_sandstone" } as Record<string, string>)[states.sand_stone_type] ?? block;
    if (original === "red_flower") block = ({ houstonia: "azure_bluet", oxeye: "oxeye_daisy", orchid: "blue_orchid" } as Record<string, string>)[states.flower_type] ?? states.flower_type ?? "poppy";
    if (original === "double_plant") block = ({ grass: "tall_grass", rose: "rose_bush", syringa: "lilac", paeonia: "peony", fern: "large_fern" } as Record<string, string>)[states.double_plant_type] ?? block;
    if (original === "tallgrass") block = states.tall_grass_type === "fern" ? "fern" : "short_grass";
    if (original === "purpur_block" && states.chisel_type === "lines") block = "purpur_pillar";
    if (original === "anvil") block = ({ slightly_damaged: "chipped_anvil", very_damaged: "damaged_anvil" } as Record<string, string>)[states.damage] ?? block;
    if (original === "shulker_box" && states.color) {
      block = (states.color === "silver" ? "light_gray" : states.color) + "_shulker_box";
      if (entity?.facing) properties.facing = faces[Number(entity.facing.value)] ?? "up";
    }
    if (original === "bed" && entity?.color) block = (dyes[Number(entity.color.value)] ?? "red") + "_bed";
    if (original === "standing_banner" || original === "wall_banner") {
      const color = dyes[15 - Number(entity?.Base?.value ?? 0)] ?? "black";
      block = color + (original === "wall_banner" ? "_wall_banner" : "_banner");
    }
    if (original === "flower_pot" && entity?.PlantBlock?.type === 10) {
      const plant = text(paletteEntry(entity.PlantBlock.value, false).Name);
      if (plant.startsWith("minecraft:") && plant !== "minecraft:air") block = "potted_" + plant.slice(10);
    }
    if (original === "cauldron" && Number(states.fill_level) > 0) {
      block = states.cauldron_liquid === "powder_snow" ? "powder_snow_cauldron" : "water_cauldron";
      properties.level = String(Math.ceil(Number(states.fill_level) / 2));
    }
    if (["lit_furnace", "lit_smoker", "lit_blast_furnace", "lit_redstone_ore"].includes(original)) properties.lit = "true";
    if (block.endsWith("_slab")) {
      properties.type = /(?:^|_)double_/.test(original) ? "double" : states.vertical_half ?? (boolean(states.top_slot_bit) === "true" ? "top" : "bottom");
      block = block.replace(/(^|_)double_/, "$1");
    }
    const torch = states.torch_facing_direction;
    if (torch && horizontal.includes(torch)) {
      block = block.replace(/torch$/, "wall_torch");
      properties.facing = horizontal[(horizontal.indexOf(torch) + 2) % 4];
    }
    if (block === "redstone_torch" || block === "redstone_wall_torch") properties.lit = String(original !== "unlit_redstone_torch");
    if (block === "repeater") properties.powered = String(original === "powered_repeater");
    if (block === "daylight_detector") properties.inverted = String(original === "daylight_detector_inverted");
    if (block === "piston_head") properties.type = original.startsWith("sticky_") ? "sticky" : "normal";
    if (block === "piston" || block === "sticky_piston") properties.extended = String(Number(entity?.State?.value) === 2);
    if (block === "lectern") properties.has_book = String(entity?.book?.type === 10);
    if (block === "note_block" && entity?.note) properties.note = String(entity.note.value);
    name = "minecraft:" + block;
  }
  for (const [key, value] of Object.entries(states)) {
    // Custom Bedrock states are qualified, Java registers their local names.
    if (!name.startsWith("minecraft:") && key.includes(":")) {
      properties[key.slice(key.indexOf(":") + 1)] = value;
      continue;
    }
    switch (key) {
      case "facing_direction": {
        const directions = ["minecraft:piston", "minecraft:sticky_piston", "minecraft:piston_head"].includes(name)
          ? ["down", "up", "south", "north", "east", "west"] : faces;
        const facing = directions[Number(value)] ?? (faces.includes(value) ? value : undefined);
        if (facing) properties.facing = facing;
        break;
      }
      case "cardinal_direction": case "block_face": properties.facing = value; break;
      case "direction": {
        const directions = name.endsWith("_trapdoor") ? ["east", "west", "south", "north"]
          : name.endsWith("_door") ? ["east", "south", "west", "north"] : horizontal;
        if (!states.cardinal_direction && directions[Number(value)]) properties.facing = directions[Number(value)];
        break;
      }
      case "weirdo_direction": properties.facing = ["east", "west", "south", "north"][Number(value)] ?? "north"; break;
      case "pillar_axis": case "portal_axis": properties.axis = value; break;
      case "upside_down_bit": properties.half = boolean(value) === "true" ? "top" : "bottom"; break;
      case "upper_block_bit": properties.half = boolean(value) === "true" ? "upper" : "lower"; break;
      case "door_hinge_bit": properties.hinge = boolean(value) === "true" ? "right" : "left"; break;
      case "head_piece_bit": properties.part = boolean(value) === "true" ? "head" : "foot"; break;
      case "open_bit": case "powered_bit": case "persistent_bit": case "in_wall_bit": case "occupied_bit": case "lit_bit":
        properties[key.slice(0, -4)] = boolean(value); break;
      case "ground_sign_direction": properties.rotation = value; break;
      case "liquid_depth": properties.level = value; break;
      case "redstone_signal": properties[name.endsWith("_pressure_plate") ? "powered" : "power"] = name.endsWith("_pressure_plate") ? String(Number(value) > 0) : value; break;
      case "repeater_delay": properties.delay = String(Number(value) + 1); break;
      case "rail_direction": if (railShapes[Number(value)]) properties.shape = railShapes[Number(value)]; break;
      case "rail_data_bit": case "button_pressed_bit": properties.powered = boolean(value); break;
      case "disarmed_bit": case "attached_bit": case "triggered_bit": properties[key.slice(0, -4)] = boolean(value); break;
      case "lever_direction": {
        const [mount, axis] = value.split("_", 2);
        properties.face = mount === "up" ? "floor" : mount === "down" ? "ceiling" : "wall";
        properties.facing = axis ? (axis === "north" ? "north" : "east") : mount;
        properties.powered = boolean(states.open_bit);
        break;
      }
      case "wall_connection_type_east": case "wall_connection_type_north": case "wall_connection_type_south": case "wall_connection_type_west":
        properties[key.slice("wall_connection_type_".length)] = value === "short" ? "low" : value; break;
      case "wall_post_bit": properties.up = boolean(value); break;
      case "attachment":
        if (name === "minecraft:bell") properties.attachment = ({ standing: "floor", hanging: "ceiling", side: "single_wall", multiple: "double_wall" } as Record<string, string>)[value] ?? value;
        if (name === "minecraft:grindstone") properties.face = ({ standing: "floor", hanging: "ceiling", side: "wall" } as Record<string, string>)[value] ?? value;
        break;
      case "candles": properties.candles = String(Number(value) + 1); break;
      case "lit": properties.lit = boolean(value); break;
      case "hanging": if (name.endsWith("lantern")) properties.hanging = boolean(value); break;
      case "extinguished": properties.lit = String(boolean(value) === "false"); break;
      case "cluster_count": properties.pickles = String(Number(value) + 1); break;
      case "dead_bit": if (name === "minecraft:sea_pickle") properties.waterlogged = String(boolean(value) === "false"); break;
      case "brushed_progress": properties.dusted = value; break;
      case "brewing_stand_slot_a_bit": case "brewing_stand_slot_b_bit": case "brewing_stand_slot_c_bit":
        properties["has_bottle_" + "abc".indexOf(key.at(-5)!)] = boolean(value); break;
      case "growth": case "weeping_vines_age": properties.age = value; break;
      case "moisturized_amount": properties.moisture = value; break;
      case "bite_counter": properties.bites = value; break;
      case "composter_fill_level": properties.level = value; break;
      case "respawn_anchor_charge": properties.charges = value; break;
      case "honey_level": properties.honey_level = value; break;
      case "age_bit": if (name === "minecraft:bamboo") properties.stage = String(Number(value)); break;
      case "bamboo_leaf_size": properties.leaves = value === "no_leaves" ? "none" : value.replace("_leaves", ""); break;
      case "bamboo_stalk_thickness": properties.age = value === "thick" ? "1" : "0"; break;
      case "vine_direction_bits":
        ["south", "west", "north", "east"].forEach((face, i) => properties[face] = String(Boolean(Number(value) & (1 << i)))); break;
      case "multi_face_direction_bits":
        ["down", "up", "south", "west", "north", "east"].forEach((face, i) => properties[face] = String(Boolean(Number(value) & (1 << i)))); break;
      case "height": if (name === "minecraft:snow") properties.layers = String(Number(value) + 1); break;
      case "vertical_half": if (!name.endsWith("_slab")) properties.half = value; break;
      default: if (!name.startsWith("minecraft:") || ["axis", "facing", "half", "shape", "age", "layers", "orientation", "type", "rotation", "level", "waterlogged", "persistent", "distance"].includes(key)) properties[key] = value;
    }
  }
  if (waterlogged && name !== "minecraft:water" && name !== "minecraft:spawner" && properties.type !== "double") properties.waterlogged = "true";
  if (name === "minecraft:lever") delete properties.open;
  if (/^minecraft:\w*(?:skull|head)$/.test(name) && name !== "minecraft:piston_head") {
    if (name === "minecraft:skull") name = "minecraft:" + (["skeleton_skull", "wither_skeleton_skull", "zombie_head", "player_head", "creeper_head", "dragon_head", "piglin_head"][Number(entity?.SkullType?.value)] ?? "skeleton_skull");
    if (horizontal.includes(properties.facing)) name = name.replace(/_(skull|head)$/, "_wall_$1");
    else {
      if (entity?.Rotation) properties.rotation = String(Math.round(Number(entity.Rotation.value) / 22.5) & 15);
      delete properties.facing;
    }
  }
  if (name.startsWith("minecraft:") && name.endsWith("_button") && properties.facing) {
    const facing = properties.facing;
    properties.face = facing === "up" ? "floor" : facing === "down" ? "ceiling" : "wall";
    if (properties.face !== "wall") properties.facing = "north";
  }
  if (["minecraft:quartz_block", "minecraft:chiseled_quartz_block", "minecraft:smooth_quartz"].includes(name)) delete properties.axis;
  if (name === "minecraft:pumpkin") delete properties.facing;
  if (name === "minecraft:jigsaw") {
    const facing = properties.facing ?? "north";
    if (!properties.orientation) properties.orientation = facing === "up" || facing === "down" ? facing + "_" + (horizontal[Number(states.rotation)] ?? "north") : facing + "_up";
    delete properties.facing;
    delete properties.rotation;
  }
  return { Name: str(name), ...(Object.keys(properties).length ? { Properties: obj(Object.fromEntries(Object.entries(properties).map(([key, value]) => [key, str(value)]))) } : {}) };
}
