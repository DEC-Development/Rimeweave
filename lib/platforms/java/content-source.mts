import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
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
    itemEntries: string[] = [];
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
    const cls = "CustomItem" + index;
    const props = item.durability
      ? "new Item.Properties().durability(" + item.durability + ")"
      : "new Item.Properties().stacksTo(" + (item.maxStackSize ?? 64) + ")";
    itemEntries.push("ITEM_" + index + (neo ? ".get()" : ""));
    register("Item", "ITEM_" + index, item.id, "new " + cls + "(" + props + ")");
    const hooks = item.events;
    classes.push(
      "static final class " +
        cls +
        " extends Item { " +
        cls +
        "(Properties props){super(props);}" +
        (hooks?.onUse
          ? '@Override public InteractionResultHolder<ItemStack> use(Level level,Player player,InteractionHand hand){ItemStack stack=player.getItemInHand(hand);if(!level.isClientSide && player instanceof ServerPlayer p)ContentEvents.item(p,stack,"onUse",Map.of());return InteractionResultHolder.sidedSuccess(stack,level.isClientSide);}'
          : "") +
        (hooks?.onUseOnBlock
          ? '@Override public InteractionResult useOn(UseOnContext ctx){Level level=ctx.getLevel();BlockPos pos=ctx.getClickedPos();if(!level.isClientSide && ctx.getPlayer() instanceof ServerPlayer p)ContentEvents.item(p,ctx.getItemInHand(),"onUseOnBlock",Map.of("block",ContentEvents.snapshot(level,level.getBlockState(pos),pos)));return InteractionResult.sidedSuccess(level.isClientSide);}'
          : "") +
        (hooks?.onHitEntity
          ? '@Override public boolean hurtEnemy(ItemStack stack,LivingEntity enemy,LivingEntity attacker){if(attacker instanceof ServerPlayer p)ContentEvents.item(p,stack,"onHitEntity",Map.of("target",Map.of("id",enemy.getUUID().toString(),"typeId",BuiltInRegistries.ENTITY_TYPE.getKey(enemy.getType()).toString())));return super.hurtEnemy(stack,enemy,attacker);}'
          : "") +
        (hooks?.onMineBlock
          ? '@Override public boolean mineBlock(ItemStack stack,Level level,BlockState state,BlockPos pos,LivingEntity actor){if(actor instanceof ServerPlayer p)ContentEvents.item(p,stack,"onMineBlock",Map.of("block",ContentEvents.snapshot(level,state,pos)));return super.mineBlock(stack,level,state,pos,actor);}'
          : "") +
        "}",
    );
  }
  const loader = neo
    ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.registries.DeferredRegister;import java.util.function.Supplier;import net.neoforged.neoforge.event.BuildCreativeModeTabContentsEvent;"
    : "import net.fabricmc.fabric.api.itemgroup.v1.ItemGroupEvents;";
  const registries = neo
    ? 'static final DeferredRegister<Block> BLOCKS=DeferredRegister.create(BuiltInRegistries.BLOCK,"' +
      c.id +
      '");static final DeferredRegister<Item> ITEMS=DeferredRegister.create(BuiltInRegistries.ITEM,"' +
      c.id +
      '");'
    : "";
  return {
    "ContentInit.java":
      "package " +
      pkg +
      ";\nimport java.util.Map;import net.minecraft.core.*;import net.minecraft.core.registries.BuiltInRegistries;import net.minecraft.resources.ResourceLocation;import net.minecraft.world.*;import net.minecraft.world.item.*;import net.minecraft.world.item.context.UseOnContext;import net.minecraft.world.level.*;import net.minecraft.world.level.block.*;import net.minecraft.world.level.block.state.*;import net.minecraft.world.entity.*;import net.minecraft.world.entity.player.Player;import net.minecraft.server.level.ServerPlayer;import net.minecraft.world.phys.BlockHitResult;" +
      loader +
      "\npublic final class ContentInit{" +
      registries +
      fields.join("\n") +
      (neo
        ? "public static void register(IEventBus bus){BLOCKS.register(bus);ITEMS.register(bus);bus.addListener(ContentInit::creativeTabs);}public static void creativeTabs(BuildCreativeModeTabContentsEvent event){if(event.getTabKey()==CreativeModeTabs.BUILDING_BLOCKS){" +
          blockEntries.map((field) => "event.accept(" + field + ");").join("") +
          "}if(event.getTabKey()==CreativeModeTabs.INGREDIENTS){" +
          itemEntries.map((field) => "event.accept(" + field + ");").join("") +
          "}}"
        : "public static void register(){ItemGroupEvents.modifyEntriesEvent(CreativeModeTabs.BUILDING_BLOCKS).register(entries->{" +
          blockEntries.map((field) => "entries.accept(" + field + ");").join("") +
          "});ItemGroupEvents.modifyEntriesEvent(CreativeModeTabs.INGREDIENTS).register(entries->{" +
          itemEntries.map((field) => "entries.accept(" + field + ");").join("") +
          "});}") +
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
  for (const item of content.items) {
    json(base + "models/item/" + item.id + ".json", {
      parent: item.handEquipped ? "minecraft:item/handheld" : "minecraft:item/generated",
      textures: { layer0: texture(item.texture) },
    });
    lang["item." + c.id + "." + item.id] = item.displayName ?? item.id;
  }
  if (Object.keys(lang).length) json(base + "lang/en_us.json", lang);
}
