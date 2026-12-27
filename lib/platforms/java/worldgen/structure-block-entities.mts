import { type Compound, type Tag, int, str, obj, list, compound, text } from "../../structures/nbt-tags.mts";
import { dyes, itemStack } from "./structure-items.mts";
import { paletteEntry } from "./structure-palette.mts";

const blockEntityIds: Record<string, string> = {
  Jigsaw: "jigsaw", JigsawBlock: "jigsaw", BrushableBlock: "brushable_block", EnchantTable: "enchanting_table",
  Chest: "chest", TrappedChest: "trapped_chest", Barrel: "barrel", Furnace: "furnace",
  BlastFurnace: "blast_furnace", Smoker: "smoker", MobSpawner: "mob_spawner", EnderChest: "ender_chest",
  Sign: "sign", HangingSign: "hanging_sign", ShulkerBox: "shulker_box", BrewingStand: "brewing_stand",
  CommandBlock: "command_block", StructureBlock: "structure_block", Hopper: "hopper", Dropper: "dropper",
  Dispenser: "dispenser", Banner: "banner", Bed: "bed", Skull: "skull", Beacon: "beacon", DecoratedPot: "decorated_pot",
};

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

export function blockEntity(tag: Compound, namespace: string, block: string): Compound | undefined {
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
