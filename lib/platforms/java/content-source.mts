import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import { javaItemSource } from "./item-source.mts";
import { javaItemElements, loadItemGeometry } from "../../compiler/models/item-geometry.mts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Files } from "../../build/artifacts.mts";

export const hasContent = (content: ContentDefinitions) =>
  !!(content.blocks.length || content.items.length);
export const emptyContent: ContentDefinitions = { blocks: [], items: [] };

export function javaContentSources(
  c: Config,
  content: ContentDefinitions,
  target: "fabric" | "neoforge",
) {
  const neo = target === "neoforge",
    pkg = "rimeweave.mod_" + c.id;
  const fields: string[] = [],
    classes: string[] = [],
    blockEntries: string[] = [],
    itemEntries: string[] = [],
    foodEntries: string[] = [],
    equipmentEntries: string[] = [];
  const register = (kind: "Block" | "Item", field: string, id: string, value: string) => {
    const registry = kind.toUpperCase();
    fields.push(
      neo
        ? "static final Supplier<" +
            kind +
            "> " +
            field +
            " = " +
            registry +
            'S.register("' +
            id +
            '",()->' +
            value +
            ");"
        : "static final " +
            kind +
            " " +
            field +
            " = Registry.register(BuiltInRegistries." +
            registry +
            ',ResourceLocation.fromNamespaceAndPath("' +
            c.id +
            '","' +
            id +
            '"),' +
            value +
            ");",
    );
  };
  for (const [index, block] of content.blocks.entries()) {
    const cls = "CustomBlock" + index,
      field = "BLOCK_" + index;
    const strength = block.destroyTime ?? 1,
      resistance = block.explosionResistance ?? strength;
    const props =
      "BlockBehaviour.Properties.of().strength(" +
      strength +
      "f," +
      resistance +
      "f).lightLevel(state->" +
      (block.light ?? 0) +
      ")" +
      (block.dropsSelf === false ? ".noLootTable()" : "");
    register("Block", field, block.id, "new " + cls + "(" + props + ")");
    blockEntries.push("BLOCK_ITEM_" + index + (neo ? ".get()" : ""));
    register(
      "Item",
      "BLOCK_ITEM_" + index,
      block.id,
      "new BlockItem(" + field + (neo ? ".get()" : "") + ",new Item.Properties())",
    );
    const hooks = block.events;
    classes.push(
      "static final class " +
        cls +
        " extends Block { " +
        cls +
        "(Properties props){super(props);}" +
        (hooks?.onPlace
          ? '@Override protected void onPlace(BlockState state,Level level,BlockPos pos,BlockState old,boolean moving){super.onPlace(state,level,pos,old,moving);if(!level.isClientSide && old.getBlock()!=this) ContentEvents.block(level,state,pos,"onPlace",Map.of("previousTypeId",ContentEvents.blockId(old)));}'
          : "") +
        (hooks?.onInteract
          ? '@Override protected InteractionResult useWithoutItem(BlockState state,Level level,BlockPos pos,Player player,BlockHitResult hit){if(!level.isClientSide && player instanceof ServerPlayer p) ContentEvents.block(level,state,pos,"onInteract",Map.of("player",ContentEvents.player(p)));return super.useWithoutItem(state,level,pos,player,hit);}'
          : "") +
        "}",
    );
  }
  for (const [index, item] of content.items.entries()) {
    const generated = javaItemSource(c.id, item, index, neo);
    const entries = item.equipment ? equipmentEntries : item.food ? foodEntries : itemEntries;
    entries.push("ITEM_" + index + (neo ? ".get()" : ""));
    fields.push(...generated.fields);
    register("Item", "ITEM_" + index, item.id, generated.value);
    classes.push(generated.source);
  }
  const tabEntries = [
    ["BUILDING_BLOCKS", blockEntries],
    ["INGREDIENTS", itemEntries],
    ["FOOD_AND_DRINKS", foodEntries],
    ["COMBAT", equipmentEntries],
  ] as const;
  const hasArmor = content.items.some(
    (item) => item.equipment && item.equipment.slot !== "offhand",
  );
  const loader = neo
    ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.registries.DeferredRegister;import net.neoforged.neoforge.registries.DeferredHolder;import java.util.function.Supplier;import net.neoforged.neoforge.event.BuildCreativeModeTabContentsEvent;"
    : "import net.fabricmc.fabric.api.itemgroup.v1.ItemGroupEvents;";
  const registries = neo
    ? 'static final DeferredRegister<Block> BLOCKS=DeferredRegister.create(BuiltInRegistries.BLOCK,"' +
      c.id +
      '");static final DeferredRegister<Item> ITEMS=DeferredRegister.create(BuiltInRegistries.ITEM,"' +
      c.id +
      '");'
    : "";
  const armorRegistry =
    neo && hasArmor
      ? 'static final DeferredRegister<ArmorMaterial> ARMORS=DeferredRegister.create(BuiltInRegistries.ARMOR_MATERIAL,"' +
        c.id +
        '");'
      : "";
  return {
    "ContentInit.java":
      "package " +
      pkg +
      ";\nimport java.util.*;import net.minecraft.world.food.FoodProperties;import net.minecraft.world.item.crafting.Ingredient;import net.minecraft.sounds.SoundEvents;import net.minecraft.core.*;import net.minecraft.core.registries.BuiltInRegistries;import net.minecraft.resources.ResourceLocation;import net.minecraft.world.*;import net.minecraft.world.item.*;import net.minecraft.world.item.context.UseOnContext;import net.minecraft.world.level.*;import net.minecraft.world.level.block.*;import net.minecraft.world.level.block.state.*;import net.minecraft.world.entity.*;import net.minecraft.world.entity.player.Player;import net.minecraft.server.level.ServerPlayer;import net.minecraft.world.phys.BlockHitResult;" +
      loader +
      "\npublic final class ContentInit{" +
      registries +
      armorRegistry +
      fields.join("\n") +
      (neo
        ? `public static void register(IEventBus bus){${hasArmor ? "ARMORS.register(bus);" : ""}BLOCKS.register(bus);ITEMS.register(bus);bus.addListener(ContentInit::creativeTabs);}public static void creativeTabs(BuildCreativeModeTabContentsEvent event){${tabEntries.map(([tab, entries]) => "if(event.getTabKey()==CreativeModeTabs." + tab + "){" + entries.map((field) => "event.accept(" + field + ");").join("") + "}").join("")}}`
        : `public static void register(){${tabEntries.map(([tab, entries]) => "ItemGroupEvents.modifyEntriesEvent(CreativeModeTabs." + tab + ").register(entries->{" + entries.map((field) => "entries.accept(" + field + ");").join("") + "});").join("")}}`) +
      classes.join("\n") +
      "}",
    "ContentEvents.java": "package " + pkg + ";\n" + contentEventsSource,
  };
}

const contentEventsSource = `import java.util.*;
import com.google.gson.Gson;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.entity.EquipmentSlot;

public final class ContentEvents {
  private static final Map<MinecraftServer,List<String>> queues=new IdentityHashMap<>();
  private static final Gson gson=new Gson();
  public static void watch(MinecraftServer server,boolean enabled) {
    if(enabled) queues.computeIfAbsent(server,key->new ArrayList<>());
    else queues.remove(server);
  }
  public static List<String> drain(MinecraftServer server) {
    List<String> queue=queues.get(server);
    if(queue==null||queue.isEmpty())return List.of();
    List<String> result=List.copyOf(queue);
    queue.clear();
    return result;
  }
  public static List<String> equipment(MinecraftServer server,String slots) {
    List<String> result=new ArrayList<>();
    for(ServerPlayer player:server.getPlayerList().getPlayers()){
      var playerSnapshot=player(player);
      for(String slot:slots.split(",")){
        ItemStack stack=player.getItemBySlot(EquipmentSlot.valueOf(slot.toUpperCase(Locale.ROOT)));
        Map<String,Object> data=new HashMap<>();data.put("player",playerSnapshot);data.put("slot",slot);
        if(!stack.isEmpty())data.put("item",Map.of("typeId",BuiltInRegistries.ITEM.getKey(stack.getItem()).toString(),"count",stack.getCount()));
        result.add(gson.toJson(data));
      }
    }
    return result;
  }
  private static void emit(MinecraftServer server,String kind,String id,String hook,Map<String,Object> data) {
    List<String> queue=queues.get(server);
    if(queue!=null)queue.add(gson.toJson(Map.of("kind",kind,"id",id,"hook",hook,"data",data)));
  }
  static String blockId(BlockState state){return BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();}
  static Map<String,Object> snapshot(Level level,BlockState state,BlockPos pos) {
    return Map.of("typeId",blockId(state),"dimensionId",level.dimension().location().toString(),"x",pos.getX(),"y",pos.getY(),"z",pos.getZ());
  }
  static Map<String,String> player(ServerPlayer player) {
    return Map.of("id",player.getUUID().toString(),"name",player.getGameProfile().getName());
  }
  static void block(Level level,BlockState state,BlockPos pos,String hook,Map<String,Object> extra) {
    Map<String,Object> data=new HashMap<>(extra);data.put("block",snapshot(level,state,pos));
    emit(level.getServer(),"block",blockId(state),hook,data);
  }
  static void item(ServerPlayer player,ItemStack stack,String hook,Map<String,Object> extra) {
    String id=BuiltInRegistries.ITEM.getKey(stack.getItem()).toString();
    Map<String,Object> data=new HashMap<>(extra);data.put("player",player(player));data.put("item",Map.of("typeId",id,"count",stack.getCount()));
    emit(player.getServer(),"item",id,hook,data);
  }
}`;

export function javaContentResources(c: Config, content: ContentDefinitions, files: Files) {
  const base = "assets/" + c.id + "/",
    lang: Record<string, string> = {};
  const json = (path: string, data: object) => {
    files[path] = JSON.stringify(data, null, 2);
  };
  const texture = (path: string) =>
    c.id + ":" + path.replace(/^textures\//, "").replace(/\.png$/, "");
  for (const block of content.blocks) {
    const id = c.id + ":" + block.id;
    json(base + "blockstates/" + block.id + ".json", {
      variants: { "": { model: c.id + ":block/" + block.id } },
    });
    json(base + "models/block/" + block.id + ".json", {
      parent: "minecraft:block/cube_all",
      textures: { all: texture(block.texture) },
    });
    json(base + "models/item/" + block.id + ".json", { parent: c.id + ":block/" + block.id });
    lang["block." + c.id + "." + block.id] = block.displayName ?? block.id;
    if (block.dropsSelf !== false)
      json("data/" + c.id + "/loot_table/blocks/" + block.id + ".json", {
        type: "minecraft:block",
        pools: [
          {
            rolls: 1,
            entries: [{ type: "minecraft:item", name: id }],
            conditions: [{ condition: "minecraft:survives_explosion" }],
          },
        ],
      });
  }
  const armorTags = new Map<string, string[]>();
  const armorTagNames = {
    head: "head_armor",
    chest: "chest_armor",
    legs: "leg_armor",
    feet: "foot_armor",
  };
  for (const item of content.items) {
    if (item.model) {
      json(base + "models/item/" + item.id + ".json", {
        parent: "minecraft:block/block",
        textures: {
          layer0: texture(item.model.texture ?? item.texture),
          particle: texture(item.model.texture ?? item.texture),
        },
        elements: javaItemElements(loadItemGeometry(c, item.model)),
        display: {
          thirdperson_righthand: {
            rotation: [0, -90, 55],
            translation: [0, 4, 0.5],
            scale: [0.85, 0.85, 0.85],
          },
          thirdperson_lefthand: {
            rotation: [0, 90, -55],
            translation: [0, 4, 0.5],
            scale: [0.85, 0.85, 0.85],
          },
          firstperson_righthand: {
            rotation: [0, -90, 25],
            translation: [1.13, 3.2, 1.13],
            scale: [0.68, 0.68, 0.68],
          },
          firstperson_lefthand: {
            rotation: [0, 90, -25],
            translation: [1.13, 3.2, 1.13],
            scale: [0.68, 0.68, 0.68],
          },
          gui: { rotation: [30, 225, 0], scale: [0.65, 0.65, 0.65] },
        },
      });
    } else {
      json(base + "models/item/" + item.id + ".json", {
        parent: item.handEquipped ? "minecraft:item/handheld" : "minecraft:item/generated",
        textures: { layer0: texture(item.texture) },
      });
    }
    if (item.equipment && item.equipment.slot !== "offhand") {
      const tag = armorTagNames[item.equipment.slot];
      const values = armorTags.get(tag) ?? [];
      values.push(c.id + ":" + item.id);
      armorTags.set(tag, values);
      const layer = item.equipment.slot === "legs" ? 2 : 1;
      const source = item.equipment.texture.endsWith(".png")
        ? item.equipment.texture
        : item.equipment.texture + ".png";
      const destination = base + "textures/models/armor/" + item.id + "_layer_" + layer + ".png";
      if (destination !== base + source)
        files[destination] = readFileSync(join(c.root, "assets", source));
    }
    lang["item." + c.id + "." + item.id] = item.displayName ?? item.id;
  }
  for (const [tag, values] of armorTags)
    json("data/minecraft/tags/item/" + tag + ".json", { replace: false, values });
  if (Object.keys(lang).length) json(base + "lang/en_us.json", lang);
}
