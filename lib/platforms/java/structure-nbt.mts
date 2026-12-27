import { gzipSync, gunzipSync } from "node:zlib";

type Compound = Record<string, Tag>;
type Tag =
  | { type: 1 | 2 | 3 | 5 | 6; value: number }
  | { type: 4; value: bigint }
  | { type: 7; value: Buffer }
  | { type: 8; value: string }
  | { type: 9; element: number; value: Tag[] }
  | { type: 10; value: Compound }
  | { type: 11; value: number[] }
  | { type: 12; value: bigint[] };
const int = (value: number): Tag => ({ type: 3, value });
const str = (value: string): Tag => ({ type: 8, value });
const obj = (value: Compound): Tag => ({ type: 10, value });
const list = (element: number, value: Tag[]): Tag => ({ type: 9, element, value });

export { type Compound, type Tag, int, str, obj, list, compound, entries, numbers, text };

// Landmark slicing consumes the two large index lists directly as little-endian ints.
export function readBedrock(data: Buffer, blockIndices?: Buffer[]): Compound {
  let offset = 0;
  const take = (length: number) => {
    if (length < 0 || length > data.length - offset) throw Error("Truncated Bedrock NBT");
    const start = offset;
    offset += length;
    return start;
  };
  const byte = () => data.readUInt8(take(1));
  const int32 = () => data.readInt32LE(take(4));
  const string = () => {
    const length = data.readUInt16LE(take(2));
    const start = take(length);
    return data.toString("utf8", start, start + length);
  };
  const array = <T,>(width: number, next: () => T) => {
    const length = int32();
    if (length < 0 || length > (data.length - offset) / width) throw Error("Invalid Bedrock NBT array length");
    return Array.from({ length }, next);
  };
  function read(type: number, parent?: string): Tag {
    switch (type) {
      case 1: return { type, value: data.readInt8(take(1)) };
      case 2: return { type, value: data.readInt16LE(take(2)) };
      case 3: return int(int32());
      case 4: return { type, value: data.readBigInt64LE(take(8)) };
      case 5: return { type, value: data.readFloatLE(take(4)) };
      case 6: return { type, value: data.readDoubleLE(take(8)) };
      case 7: {
        const length = int32(), start = take(length);
        const bytes = data.subarray(start, start + length);
        // Retained block entities must not keep the entire source structure alive.
        return { type, value: blockIndices ? Buffer.from(bytes) : bytes };
      }
      case 8: return str(string());
      case 9: {
        const element = byte();
        return list(element, array(1, () => read(element)));
      }
      case 10: {
        const result: Compound = Object.create(null);
        for (let kind = byte(); kind !== 0; kind = byte()) {
          const key = string();
          if (blockIndices && kind === 9 && key === "block_indices") {
            const element = byte(), count = int32();
            if ((element !== 9 && element !== 11) || count < 1 || count > 2) throw Error("Invalid structure block layers");
            for (let i = 0; i < count; i++) {
              const indexType = element === 9 ? byte() : 3;
              const length = int32() * 4;
              // Entity-only structures encode empty lists with TAG_End.
              if (indexType !== 3 && (length || indexType !== 0)) throw Error("Expected Bedrock block indices");
              const start = take(length);
              blockIndices.push(data.subarray(start, start + length));
            }
          } else result[key] = read(kind);
        }
        return obj(result);
      }
      case 11: return { type, value: array(4, int32) };
      case 12: return { type, value: array(8, () => data.readBigInt64LE(take(8))) };
      default: throw Error("Unsupported Bedrock NBT tag " + type);
    }
  }
  if (byte() !== 10) throw Error("Expected a Bedrock NBT compound");
  string();
  return compound(read(10));
}

function writeNbt(root: Compound, little: boolean): Buffer {
  let data = Buffer.alloc(4096), offset = 0;
  function reserve(length: number) {
    if (offset + length > data.length) {
      const next = Buffer.alloc(Math.max(data.length * 2, offset + length));
      data.copy(next, 0, 0, offset);
      data = next;
    }
    const start = offset;
    offset += length;
    return start;
  }
  function byte(value: number) { const at = reserve(1); data[at] = value; }
  function int32(value: number) { const at = reserve(4); data[little ? "writeInt32LE" : "writeInt32BE"](value, at); }
  function long(value: bigint) { const at = reserve(8); data[little ? "writeBigInt64LE" : "writeBigInt64BE"](value, at); }
  function string(value: string) {
    if (little) {
      const length = Buffer.byteLength(value), start = reserve(2 + length);
      data.writeUInt16LE(length, start);
      data.write(value, start + 2, length, "utf8");
      return;
    }
    // Java's DataOutput.writeUTF uses modified UTF-8 over UTF-16 code units.
    const start = reserve(2);
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code >= 1 && code <= 0x7f) byte(code);
      else if (code <= 0x7ff) { byte(0xc0 | (code >> 6)); byte(0x80 | (code & 0x3f)); }
      else { byte(0xe0 | (code >> 12)); byte(0x80 | ((code >> 6) & 0x3f)); byte(0x80 | (code & 0x3f)); }
    }
    data.writeUInt16BE(offset - start - 2, start);
  }
  function write(tag: Tag) {
    switch (tag.type) {
      case 1: byte(tag.value); break;
      case 2: { const at = reserve(2); data[little ? "writeInt16LE" : "writeInt16BE"](tag.value, at); break; }
      case 3: int32(tag.value); break;
      case 4: long(tag.value); break;
      case 5: { const at = reserve(4); data[little ? "writeFloatLE" : "writeFloatBE"](tag.value, at); break; }
      case 6: { const at = reserve(8); data[little ? "writeDoubleLE" : "writeDoubleBE"](tag.value, at); break; }
      case 7: { int32(tag.value.length); const at = reserve(tag.value.length); tag.value.copy(data, at); break; }
      case 8: string(tag.value); break;
      case 9: byte(tag.element); int32(tag.value.length); tag.value.forEach(write); break;
      case 10:
        for (const [key, child] of Object.entries(tag.value)) { byte(child.type); string(key); write(child); }
        byte(0);
        break;
      case 11: int32(tag.value.length); tag.value.forEach(int32); break;
      case 12: int32(tag.value.length); tag.value.forEach(long); break;
    }
  }
  byte(10);
  string("");
  write(obj(root));
  return data.subarray(0, offset);
}

export function writeBedrock(root: Compound): Buffer {
  return Buffer.from(writeNbt(root, true));
}

function writeJava(root: Compound): Buffer {
  return gzipSync(writeNbt(root, false));
}

function compound(tag?: Tag): Compound {
  if (tag?.type !== 10) throw Error("Expected a Bedrock NBT compound");
  return tag.value;
}
function entries(tag?: Tag): Tag[] {
  if (tag?.type !== 9) throw Error("Expected a Bedrock NBT list");
  return tag.value;
}
function numbers(tag?: Tag): number[] {
  if (tag?.type === 11) return tag.value;
  return entries(tag).map(item => {
    if (typeof item.value !== "number") throw Error("Expected a Bedrock NBT number");
    return item.value;
  });
}
function text(tag?: Tag): string {
  if (tag?.type !== 8) throw Error("Expected a Bedrock NBT string");
  return tag.value;
}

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
const dyes = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "light_gray", "cyan", "purple", "blue", "brown", "green", "red", "black"];
const slabMaterials: Record<string, string> = { brick: "brick", wood: "petrified_oak", stone: "smooth_stone" };
const wallMaterials: Record<string, string> = { end_brick: "end_stone_brick" };
const railShapes = ["north_south", "east_west", "ascending_east", "ascending_west", "ascending_north", "ascending_south", "south_east", "south_west", "north_west", "north_east"];
const faces = ["down", "up", "north", "south", "west", "east"];
const horizontal = ["south", "west", "north", "east"];
const boolean = (value: string) => value === "1" || value === "true" ? "true" : "false";

function paletteEntry(entry: Compound, waterlogged: boolean, entity?: Compound): Compound {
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

const blockEntityIds: Record<string, string> = {
  Jigsaw: "jigsaw", JigsawBlock: "jigsaw", BrushableBlock: "brushable_block", EnchantTable: "enchanting_table",
  Chest: "chest", TrappedChest: "trapped_chest", Barrel: "barrel", Furnace: "furnace",
  BlastFurnace: "blast_furnace", Smoker: "smoker", MobSpawner: "mob_spawner", EnderChest: "ender_chest",
  Sign: "sign", HangingSign: "hanging_sign", ShulkerBox: "shulker_box", BrewingStand: "brewing_stand",
  CommandBlock: "command_block", StructureBlock: "structure_block", Hopper: "hopper", Dropper: "dropper",
  Dispenser: "dispenser", Banner: "banner", Bed: "bed", Skull: "skull", Beacon: "beacon", DecoratedPot: "decorated_pot",
};
function itemStack(tag?: Tag, countTag?: Tag): Compound | undefined {
  if (tag?.type !== 10) return;
  const item = tag.value;
  const name = item.Name ?? item.id;
  const count = Number(countTag?.value ?? item.Count?.value ?? item.count?.value ?? 0);
  if (name?.type !== 8 || !name.value || count <= 0) return;
  let id = name.value;
  const damage = Number(item.Damage?.value ?? 0);
  const components: Compound = item.components?.type === 10 ? { ...item.components.value } : {};
  if (id === "minecraft:potion" && damage === 31) {
    components["minecraft:potion_contents"] = obj({ potion: str("minecraft:strength") });
  } else if (id === "minecraft:arrow" && damage === 25) {
    id = "minecraft:tipped_arrow";
    components["minecraft:potion_contents"] = obj({ potion: str("minecraft:strong_harming") });
  } else if (id === "minecraft:emptymap") id = "minecraft:map";
  else if (id === "minecraft:frame") id = "minecraft:item_frame";
  else if (id === "minecraft:banner") id = "minecraft:" + (dyes[15 - damage] ?? "white") + "_banner";
  else if (id === "minecraft:banner_pattern" && damage === 4) id = "minecraft:globe_banner_pattern";
  else if (id === "minecraft:map" && item.tag?.type === 10 && item.tag.value.map_uuid) id = "minecraft:filled_map";
  return { id: str(id), count: int(count), ...(Object.keys(components).length ? { components: obj(components) } : {}) };
}

function lootTableId(value: string, namespace: string): string {
  const path = value.replace(/^loot_tables\//, "").replace(/\.json$/, "");
  if (path.includes(":")) return path;
  if (path.startsWith("rimeweave/")) return namespace + ":" + path;
  if (value.startsWith("loot_tables/") && /^(chests|entities)\//.test(path)) {
    // Migrated loot definitions use IDs derived from their Bedrock paths.
    return namespace + ":rimeweave/l_" + path.replaceAll("/", "_");
  }
  return (path.startsWith("chests/") ? "minecraft:" : namespace + ":") + path;
}

function blockEntity(tag: Compound, namespace: string, block: string): Compound | undefined {
  if (!tag.id) return;
  const kind = text(tag.id);
  const id = kind.includes(":") ? kind : "minecraft:" + (blockEntityIds[kind] ?? kind.toLowerCase());
  const namespaced = (value: string) => value.includes(":") ? value : namespace + ":" + value;
  if (id === "minecraft:jigsaw") {
    const get = (key: string, fallback: string) => tag[key]?.type === 8 && tag[key].value ? tag[key].value : fallback;
    const pool = get("target_pool", get("pool", "minecraft:empty"));
    let final = get("final_state", "minecraft:air");
    if (/^minecraft:[a-z0-9_]+$/.test(final)) {
      const state = paletteEntry({ name: str(final), states: obj({}) }, false);
      final = text(state.Name);
      if (state.Properties && compound(state.Properties).type?.value === "double") final += "[type=double]";
    }
    return {
      id: str(id), name: str(namespaced(get("name", "minecraft:empty"))), target: str(namespaced(get("target", "minecraft:empty"))),
      pool: str(namespaced(pool)), final_state: str(final),
      joint: str(get("joint", "rollable")), selection_priority: tag.selection_priority ?? int(0), placement_priority: tag.placement_priority ?? int(0),
    };
  }
  if (["PistonArm", "DaylightDetector", "Music", "Cauldron", "FlowerPot", "Lodestone"].includes(kind)) return;
  const { x, y, z, isMovable, pairx, pairz, pairlead, Findable, ...result } = tag;
  result.id = str(block === "minecraft:trapped_chest" ? block : id);
  if (result.LootTable?.type === 8) {
    result.LootTable = str(lootTableId(result.LootTable.value, namespace));
    if (result.LootTableSeed && typeof result.LootTableSeed.value === "number") {
      result.LootTableSeed = { type: 4, value: BigInt(result.LootTableSeed.value) };
    }
  }
  if (id === "minecraft:banner") {
    const patterns: Record<string, string> = {
      vhr: "half_vertical_right", bri: "bricks", cbo: "curly_border", tts: "triangles_top", bo: "border",
      tt: "triangle_top", moj: "mojang", flo: "flower", cre: "creeper", sc: "stripe_center", ms: "small_stripes",
      gru: "gradient_up", sku: "skull",
    };
    if (result.Patterns?.type === 9) result.patterns = list(10, result.Patterns.value.flatMap(tag => {
      const layer = compound(tag);
      const pattern = layer.Pattern?.type === 8 ? patterns[layer.Pattern.value] : undefined;
      const color = dyes[15 - Number(layer.Color?.value)];
      return pattern && color ? [obj({ pattern: str("minecraft:" + pattern), color: str(color) })] : [];
    }));
    delete result.Patterns;
    delete result.Base;
    delete result.Type;
  }
  if (id === "minecraft:sign" || id === "minecraft:hanging_sign") {
    const side = (data: Compound) => {
      const lines = data.Text?.type === 8 ? data.Text.value.split("\n") : [];
      return obj({ messages: list(8, Array.from({ length: 4 }, (_, i) => str(JSON.stringify({ text: lines[i] ?? "" })))),
        has_glowing_text: { type: 1, value: Number(data.IgnoreLighting?.value ?? 0) } });
    };
    return { id: str(id), front_text: side(result.FrontText?.type === 10 ? result.FrontText.value : result),
      back_text: side(result.BackText?.type === 10 ? result.BackText.value : {}),
      is_waxed: result.IsWaxed ?? { type: 1, value: 0 } };
  }
  if (id === "minecraft:brushable_block") {
    delete result.brush_count;
    delete result.brush_direction;
    delete result.type;
  }
  if (id === "minecraft:mob_spawner" && result.EntityIdentifier?.type === 8) {
    const entityId = result.EntityIdentifier.value;
    if (entityId) result.SpawnData = obj({ entity: obj({ id: str(entityId) }) });
    delete result.EntityIdentifier;
    delete result.DisplayEntityHeight;
    delete result.DisplayEntityWidth;
    delete result.DisplayEntityScale;
  }
  if (result.Items?.type === 9) result.Items = list(10, result.Items.value.flatMap(item => {
    const stack = itemStack(item);
    if (!stack) return [];
    const slot = compound(item).Slot;
    if (slot) {
      const position = Number(slot.value);
      stack.Slot = id === "minecraft:brewing_stand" ? { type: 1, value: [3, 0, 1, 2, 4][position] ?? position } : slot;
    }
    return [obj(stack)];
  }));
  if (id === "minecraft:brewing_stand") {
    if (result.CookTime) result.BrewTime = result.CookTime;
    if (result.FuelAmount) result.Fuel = { type: 1, value: Number(result.FuelAmount.value) };
    delete result.CookTime;
    delete result.FuelAmount;
    delete result.FuelTotal;
  }
  if (["minecraft:furnace", "minecraft:blast_furnace", "minecraft:smoker"].includes(id)) {
    delete result.BurnDuration;
    delete result.StoredXPInt;
  }
  if (id === "minecraft:lectern") {
    const book = itemStack(result.book);
    if (book) result.Book = obj(book);
    if (result.page) result.Page = int(Number(result.page.value));
    delete result.book;
    delete result.page;
    delete result.hasBook;
    delete result.totalPages;
  }
  if (id === "minecraft:jukebox" && result.RecordItem?.type === 10) {
    const record = itemStack(result.RecordItem);
    if (record) result.RecordItem = obj(record);
  }
  if (id === "minecraft:campfire") {
    const cookingTimes: number[] = [];
    const items: Tag[] = [];
    for (let i = 1; i <= 4; i++) {
      const stack = itemStack(result["Item" + i]);
      cookingTimes.push(Number(result["ItemTime" + i]?.value ?? 0));
      if (stack) items.push(obj({ ...stack, Slot: { type: 1, value: i - 1 } }));
      delete result["Item" + i];
      delete result["ItemTime" + i];
    }
    result.Items = list(10, items);
    result.CookingTimes = { type: 11, value: cookingTimes };
    result.CookingTotalTimes = { type: 11, value: [600, 600, 600, 600] };
  }
  return result;
}

const villagerTypes = ["plains", "desert", "jungle", "savanna", "snow", "swamp", "taiga"];
const villagerProfessions = ["armorer", "butcher", "cartographer", "cleric", "farmer", "fisherman", "fletcher", "leatherworker", "librarian", "mason", "nitwit", "shepherd", "toolsmith", "weaponsmith"];

function villager(nbt: Compound): Compound {
  const { definitions, Variant, MarkVariant, SkinID, TradeTier, TradeExperience, TradeTablePath, Offers,
    IsBaby, ChestItems, Attributes, ...result } = nbt;
  const flags = definitions?.type === 9 ? definitions.value.map(tag => tag.value) : [];
  const profession = villagerProfessions.find(value => flags.includes("+" + value)) ?? "none";
  result.VillagerData = obj({
    type: str("minecraft:" + (villagerTypes[Number(SkinID?.value)] ?? "plains")),
    profession: str("minecraft:" + profession),
    level: int(Math.min(5, Math.max(1, Number(TradeTier?.value ?? 0) + 1))),
  });
  result.Xp = int(Number(TradeExperience?.value ?? 0));
  if (IsBaby) result.Age = int(Number(IsBaby.value) ? -24000 : 0);
  if (ChestItems?.type === 9) {
    result.Inventory = list(10, ChestItems.value.flatMap(tag => {
      const stack = itemStack(tag);
      return stack ? [obj(stack)] : [];
    }));
  }
  if (Offers?.type === 10 && Offers.value.Recipes?.type === 9) {
    result.Offers = obj({ Recipes: list(10, Offers.value.Recipes.value.flatMap(tag => {
      const recipe = compound(tag);
      const buy = itemStack(recipe.buyA, recipe.buyCountA);
      const buyB = itemStack(recipe.buyB, recipe.buyCountB);
      const sell = itemStack(recipe.sell);
      if (!buy || !sell) return [];
      return [obj({
        buy: obj(buy), ...(buyB ? { buyB: obj(buyB) } : {}), sell: obj(sell),
        uses: recipe.uses ?? int(0), maxUses: recipe.maxUses ?? int(4),
        rewardExp: recipe.rewardExp ?? { type: 1, value: 1 }, xp: recipe.traderExp ?? int(0),
        priceMultiplier: recipe.priceMultiplierA ?? { type: 5, value: 0 }, demand: recipe.demand ?? int(0),
      })];
    })) });
  }
  return result;
}

function structureEntity(pos: number[], nbt: Compound): Tag {
  return obj({ pos: list(6, pos.map(value => ({ type: 6, value }))),
    blockPos: list(3, pos.map(value => int(Math.floor(value)))), nbt: obj(nbt) });
}

// Bedrock stores frames in the block layer. Java hangs an entity against the supporting face.
function itemFrame(pos: number[], source: Compound, data: Compound): Tag {
  const facing = Number(compound(source.states).facing_direction?.value ?? 2);
  const center = pos.map(value => value + 0.5);
  const axis = [1, 1, 2, 2, 0, 0][facing];
  center[axis] += (facing % 2 ? -1 : 1) * 15 / 32;
  const item = itemStack(data.Item);
  return structureEntity(center, {
    id: str(text(source.name) === "minecraft:glow_frame" ? "minecraft:glow_item_frame" : "minecraft:item_frame"),
    Facing: { type: 1, value: facing },
    ItemRotation: { type: 1, value: Math.round(Number(data.ItemRotation?.value ?? 0) / 45) & 7 },
    ItemDropChance: { type: 5, value: Number(data.ItemDropChance?.value ?? 1) },
    ...(item ? { Item: obj(item) } : {}),
  });
}

/** Convert little-endian Bedrock .mcstructure to a Java 1.21.1 gzip structure template. */
export function convertMcstructure(input: Buffer, namespace: string): Buffer {
  const layers: Buffer[] = [];
  const root = readBedrock(input[0] === 0x1f && input[1] === 0x8b ? gunzipSync(input) : input, layers);
  const size = numbers(root.size);
  if (size.length !== 3 || size.some(n => !Number.isSafeInteger(n) || n < 1)) throw Error("Invalid structure size");
  const [, height, width] = size;
  const structure = compound(root.structure);
  const volume = size[0] * height * width;
  const structurePalette = compound(structure.palette);
  const noBlocks = layers.length > 0 && layers.every(layer => layer.length === 0) && !structurePalette.default;
  if (!noBlocks && (!layers.length || layers.some(layer => layer.length !== volume * 4))) throw Error("Invalid structure block indices");
  const sourcePalette = noBlocks ? {} : compound(structurePalette.default);
  const rawPalette = noBlocks ? [] : entries(sourcePalette.block_palette).map(compound);
  const positionData = sourcePalette.block_position_data ? compound(sourcePalette.block_position_data) : {};
  const entityAt = (index: number) => {
    const data = positionData[index];
    const entity = data && compound(data).block_entity_data;
    return entity && compound(entity);
  };
  const palette: Tag[] = [], blocks: Tag[] = [], entities: Tag[] = [], states = new Map<string, number>();
  const byIndex = new Map<number, number>();
  for (let i = 0; !noBlocks && i < volume; i++) {
    const primary = layers[0].readInt32LE(i * 4), secondary = layers[1]?.readInt32LE(i * 4) ?? -1;
    if (primary === -1 && secondary === -1) continue;
    const source = rawPalette[primary === -1 ? secondary : primary];
    if (!source || (secondary !== -1 && !rawPalette[secondary])) throw Error("Invalid structure palette index at " + i);
    const water = secondary !== -1 && ["minecraft:water", "minecraft:flowing_water"].includes(text(rawPalette[secondary].name));
    const pos = [Math.floor(i / (height * width)), Math.floor(i / width) % height, i % width];
    const entity = entityAt(i);
    // Plain blocks repeat across large landmarks. States derived from block entities are per position.
    const sourceIndex = (primary === -1 ? secondary : primary) * 2 + Number(water && primary !== -1);
    const existing = !entity ? byIndex.get(sourceIndex) : undefined;
    if (existing !== undefined) {
      blocks.push(obj({ pos: list(3, pos.map(int)), state: int(existing) }));
      continue;
    }
    const frame = source.name.value === "minecraft:frame" || source.name.value === "minecraft:glow_frame";
    const state: Compound = frame ? { Name: str(water ? "minecraft:water" : "minecraft:air") }
      : paletteEntry(primary !== -1 && water && text(source.name) === "minecraft:air" ? rawPalette[secondary] : source, water && primary !== -1, entity);
    const name = text(state.Name);
    if (name === "minecraft:structure_void") continue;
    if (name === "minecraft:chest" || name === "minecraft:trapped_chest") {
      const properties = state.Properties ? compound(state.Properties) : {};
      properties.type = str("single");
      state.Properties = obj(properties);
      if (entity?.pairx && entity.pairz && entity.x && entity.z && properties.facing) {
        const dx = Number(entity.pairx.value) - Number(entity.x.value);
        const dz = Number(entity.pairz.value) - Number(entity.z.value);
        const partnerFacing = dx === 1 ? "east" : dx === -1 ? "west" : dz === 1 ? "south" : "north";
        const facing = horizontal.indexOf(text(properties.facing));
        const otherX = pos[0] + dx, otherZ = pos[2] + dz;
        if (Math.abs(dx) + Math.abs(dz) === 1 && facing >= 0 && otherX >= 0 && otherX < size[0] && otherZ >= 0 && otherZ < width) {
          const other = entityAt(i + dx * height * width + dz);
          if (other?.pairx?.value === entity.x.value && other?.pairz?.value === entity.z.value && other.id?.value === entity.id?.value) {
            if (partnerFacing === horizontal[(facing + 1) % 4]) properties.type = str("left");
            if (partnerFacing === horizontal[(facing + 3) % 4]) properties.type = str("right");
          }
        }
      }
    }
    const key = JSON.stringify(state);
    let index = states.get(key);
    if (index === undefined) {
      index = palette.length;
      palette.push(obj(state));
      states.set(key, index);
    }
    if (!entity && !frame && name !== "minecraft:chest" && name !== "minecraft:trapped_chest") byIndex.set(sourceIndex, index);
    const block: Compound = { pos: list(3, pos.map(int)), state: int(index) };
    if (frame) entities.push(itemFrame(pos, source, entity ?? {}));
    else if (entity) {
      const nbt = blockEntity(entity, namespace, name);
      if (nbt) block.nbt = obj(nbt);
    }
    blocks.push(obj(block));
  }
  const origin = root.structure_world_origin ? numbers(root.structure_world_origin) : [0, 0, 0];
  for (const entity of entries(structure.entities)) {
    const { identifier, id, Pos, UniqueID, UUID, ...nbt } = compound(entity);
    const name = identifier ?? id;
    if (name?.type !== 8 || !Pos) continue;
    const pos = numbers(Pos).map((value, index) => value - origin[index]);
    const isVillager = name.value === "minecraft:villager_v2" || name.value === "minecraft:zombie_villager_v2";
    const entityNbt = isVillager ? villager(nbt) : nbt;
    entityNbt.id = isVillager ? str(name.value.replace(/_v2$/, "")) : name;
    entities.push(structureEntity(pos, entityNbt));
  }
  return writeJava({ DataVersion: int(3955), size: list(3, size.map(int)), palette: list(10, palette), blocks: list(10, blocks), entities: list(10, entities) });
}
