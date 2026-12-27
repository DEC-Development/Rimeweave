import { javaWorldgen } from "../worldgen.mts";
import { javaCreative } from "./creative.mts";
import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import { toolProfile } from "../../../compiler/tools/tool-profile.mts";
import { javaProjectileSources } from "./projectile-source.mts";
import { rangedAppearance } from "../../../compiler/items/projectiles.mts";
import { javaStationSource, javaStorageSource } from "./stations.mts";
import { javaEffectFields } from "./status.mts";
import { javaItemSource } from "./item-source.mts";
import { javaBlockPropertySource,javaBlockSource } from "./block-source.mts";
import { catalogPath, staticBlockCatalog, staticBlockSource, staticModel } from "./static-blocks.mts";
import { blockCombinations } from "../../../compiler/blocks/states.mts";
import { javaItemElements, loadItemGeometry } from "../../../compiler/models/item-geometry.mts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Files } from "../../../build/artifacts.mts";

export const hasContent = (content: ContentDefinitions) =>
  !!(content.dimensions?.length || content.blocks.length || content.items.length || content.projectiles?.length || content.effects?.length);
export const emptyContent: ContentDefinitions = { blocks: [], items: [] };

export function javaContentSources(
  c: Config,
  content: ContentDefinitions,
  target: "fabric" | "neoforge" | "forge",
) {
  const neo = target !== "fabric",
    pkg = "rimeweave.mod_" + c.id;
  const fields: string[] = [],
    classes: string[] = [];
  const projectileSources=javaProjectileSources(c,content,neo);
  fields.push(...javaEffectFields(c,content,neo));
  fields.push(...projectileSources.fields);classes.push(...projectileSources.classes);
  if (content.blocks.some(staticModel)) fields.push(staticBlockSource(c.id,neo));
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
        // Keep <clinit> below the JVM's 64 KiB method limit for large packs.
        // A factory per registration preserves final fields and their dependency order.
        : "static final " +
            kind +
            " " +
            field +
            " = create_" + field + "(); private static " + kind + " create_" + field +
            "(){return Registry.register(BuiltInRegistries." +
            registry +
            ',ResourceLocation.fromNamespaceAndPath("' +
            c.id +
            '","' +
            id +
            '"),' +
            value +
            ");}",
    );
  };
  for (const [index, block] of content.blocks.entries()) {
    if (staticModel(block)) continue;
    const cls = "CustomBlock" + index,
      field = "BLOCK_" + index;
    const strength = block.destroyTime ?? 1,
      resistance = block.explosionResistance ?? strength;
    if(block.friction!==undefined&&!(block.friction>=0&&block.friction<=1)) throw Error("Invalid friction "+block.id);
    const props =
      "BlockBehaviour.Properties.of().strength(" +
      strength +
      "f," +
      resistance +
      "f).lightLevel(state->" +
      cls + ".light(state)" +
      ")" +
      (block.friction!==undefined?".friction("+Number(block.friction)+"f)":"")+
      (block.pistonReaction?".pushReaction(net.minecraft.world.level.material.PushReaction."+(block.pistonReaction==="block"?"BLOCK":"DESTROY")+")":"")+
      (block.redstoneConductor!==undefined?".isRedstoneConductor((s,l,p)->"+Boolean(block.redstoneConductor)+")":"")+
      (block.dropsSelf === false && !block.loot ? ".noLootTable()" : "")+
      (block.events?.onRandomTick?".randomTicks()":"")+(block.collision!==undefined||block.model||block.variants?.some(variant=>variant.model||variant.collision!==undefined)?".noOcclusion()":"");
    register("Block", field, block.id, "new " + cls + "(" + props + ")");
    register(
      "Item",
      "BLOCK_ITEM_" + index,
      block.id,
      "new BlockItem(" + field + (neo ? ".get()" : "") + ",new Item.Properties())",
    );
    classes.push(javaBlockSource(block,cls,index,neo));
  }
  const storage=javaStorageSource(c,content,neo);fields.push(...storage.fields);classes.push(...storage.classes,javaStationSource(c,content));
  // Both immediate and deferred registration need the remainder first. Keep field indices stable.
  const itemIndices = new Map(content.items.map((item, index) => [item.id, index]));
  const registrationState = new Map<number, "visiting" | "registered">();
  function registerItem(index: number) {
    const item = content.items[index];
    if (registrationState.get(index) === "registered") return;
    if (registrationState.has(index)) throw Error("Cyclic craft remainder: " + item.id);
    registrationState.set(index, "visiting");
    let remainder: number | undefined;
    if (item.craftRemainder !== undefined) {
      remainder = itemIndices.get(item.craftRemainder);
      if (remainder === undefined) throw Error("Unknown craft remainder: " + item.craftRemainder);
      registerItem(remainder);
    }
    const generated = javaItemSource(c.id, item, index, neo, c.mode === "runtime", target === "forge", remainder);
    fields.push(...generated.fields);
    register("Item", "ITEM_" + index, item.id, generated.value);
    classes.push(generated.source);
    registrationState.set(index, "registered");
  }
  for (const index of content.items.keys()) registerItem(index);
  const groups=new Map<string,string[]>();
  if(c.mode==="runtime")for(const [i,item] of content.items.entries()){
    const key=item.cooldownCategory;
    if(!key)continue;
    if(!/^[a-z0-9_.:-]+$/.test(key))throw Error("Invalid cooldown category "+key);
    const refs=groups.get(key)??[];
    refs.push("ITEM_"+i+(neo?".get()":""));
    groups.set(key,refs);
  }
  classes.push(`static void applyCooldown(Player player,Item item,int ticks){
    ${[...groups].map(([key,refs])=>`if(player instanceof ServerPlayer p&&(${refs.map(r=>"item=="+r).join("||")})){
      GameAccess.cooldown(p,"${key}",List.of(${refs.join(",")}),ticks);return;
    }`).join("")}
    player.getCooldowns().addCooldown(item,ticks);
  }`);
  const setup:string[]=[];
  for(const [i,item] of content.items.entries()){
    const ref="ITEM_"+i+(neo?".get()":"");
    if(item.fuelTicks!==undefined){
      if(!Number.isSafeInteger(item.fuelTicks)||item.fuelTicks<1) throw Error("Invalid fuel "+item.id);
      if(!neo)setup.push(`net.fabricmc.fabric.api.registry.FuelRegistry.INSTANCE.add(${ref},${item.fuelTicks});`);
    }
    if(item.compostChance!==undefined){
      if(!(item.compostChance>=0&&item.compostChance<=1))throw Error("Invalid compost "+item.id);
      setup.push(`ComposterBlock.COMPOSTABLES.put(${ref},${Number(item.compostChance)}f);`);
    }
  }
  for(const [i,b] of content.blocks.entries())if(b.flammability){
    const {spread,burn}=b.flammability;
    if(![spread,burn].every(v=>Number.isSafeInteger(v)&&v>=0))throw Error("Invalid flammability "+b.id);
    if(!neo)setup.push(`net.fabricmc.fabric.api.registry.FlammableBlockRegistry.getDefaultInstance().add(BLOCK_${i},${spread},${burn});`);
  }
  const init=neo&&setup.length?"bus.addListener((net.neoforged.fml.event.lifecycle.FMLCommonSetupEvent e)->e.enqueueWork(()->{"+setup.join("")+"}));":setup.join("");
  const {declarations, registration, tabEntries} = javaCreative(c.id, content, neo);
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
    ...(content.dimensions?.length ? {"ContentTerrain.java":javaWorldgen(c.id,content.dimensions,neo)} : {}),
    "ContentInit.java":
      "package " +
      pkg +
      ";\nimport java.util.*;import net.minecraft.world.food.FoodProperties;import net.minecraft.world.item.crafting.*;import net.minecraft.world.inventory.*;import net.minecraft.world.level.block.entity.*;import net.minecraft.world.entity.player.Inventory;import net.minecraft.network.chat.Component;import net.minecraft.nbt.CompoundTag;import net.minecraft.sounds.SoundEvents;import net.minecraft.core.*;import net.minecraft.core.registries.BuiltInRegistries;import net.minecraft.tags.*;import net.minecraft.resources.ResourceLocation;import net.minecraft.world.*;import net.minecraft.world.item.*;import net.minecraft.world.item.context.UseOnContext;import net.minecraft.world.item.context.BlockPlaceContext;import net.minecraft.world.level.*;import net.minecraft.world.level.block.*;import net.minecraft.world.level.block.state.*;import net.minecraft.world.entity.*;import net.minecraft.world.entity.player.Player;import net.minecraft.server.level.ServerPlayer;import net.minecraft.world.phys.*;import net.minecraft.world.entity.projectile.*;import net.minecraft.world.item.component.ChargedProjectiles;import net.minecraft.core.component.DataComponents;" +
      loader +
      "\npublic final class ContentInit{" +
      registries +
      armorRegistry +
      (neo&&content.effects?.length?`static final DeferredRegister<net.minecraft.world.effect.MobEffect> EFFECTS=DeferredRegister.create(BuiltInRegistries.MOB_EFFECT,"${c.id}");`:"") +
      (neo&&storage.fields.length?`static final DeferredRegister<BlockEntityType<?>> BLOCK_ENTITIES=DeferredRegister.create(BuiltInRegistries.BLOCK_ENTITY_TYPE,"${c.id}");`:"") +
      (neo&&content.projectiles?.length?`static final DeferredRegister<EntityType<?>> PROJECTILE_TYPES=DeferredRegister.create(BuiltInRegistries.ENTITY_TYPE,"${c.id}");`:"") +
      fields.join("\n") + declarations +
      (neo
        ? `public static void register(IEventBus bus){${init}${content.dimensions?.length?"ContentTerrain.register(bus);":""}${hasArmor ? "ARMORS.register(bus);" : ""}BLOCKS.register(bus);ITEMS.register(bus);${registration}${content.effects?.length?"EFFECTS.register(bus);":""}${storage.fields.length?"BLOCK_ENTITIES.register(bus);":""}${content.projectiles?.length?"PROJECTILE_TYPES.register(bus);":""}bus.addListener(ContentInit::creativeTabs);}public static void creativeTabs(BuildCreativeModeTabContentsEvent event){${tabEntries.map(([tab, entries]) => "if(event.getTabKey()==CreativeModeTabs." + tab + "){" + entries.map((field) => "event.accept(" + field + ");").join("") + "}").join("")}}`
        : `public static void register(){${init}${content.dimensions?.length?"ContentTerrain.register();":""}${registration}${tabEntries.map(([tab, entries]) => "ItemGroupEvents.modifyEntriesEvent(CreativeModeTabs." + tab + ").register(entries->{" + entries.map((field) => "entries.accept(" + field + ");").join("") + "});").join("")}}`) +
      (content.blocks.some(block=>block.states)?javaBlockPropertySource:"") + classes.join("\n") +
      "}",
    "ContentEvents.java": "package " + pkg + ";\n" + contentEventsSource.replace("__CONTENT_NAMESPACE__",c.id),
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
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.projectile.Projectile;
import net.minecraft.world.phys.Vec3;

public final class ContentEvents {
  private static final Map<MinecraftServer,List<String>> queues=new IdentityHashMap<>();
  private static final Gson gson=new Gson();
  private static final String NAMESPACE="__CONTENT_NAMESPACE__";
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
        if(!stack.isEmpty())data.put("item",itemSnapshot(stack));
        result.add(gson.toJson(data));
      }
    }
    return result;
  }
  private static void emit(MinecraftServer server,String kind,String id,String hook,Map<String,Object> data) {
    List<String> queue=queues.get(server);
    if(queue!=null)queue.add(gson.toJson(Map.of("kind",kind,"id",id,"hook",hook,"data",data)));
  }
  static Map<String,Object> itemSnapshot(ItemStack stack){
    Map<String,Object> result=new HashMap<>();result.put("typeId",BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());result.put("count",stack.getCount());
    if(stack.isDamageableItem())result.put("durability",Map.of("max",stack.getMaxDamage(),"remaining",stack.getMaxDamage()-stack.getDamageValue()));
    return result;
  }
  static void durabilityEvent(ServerPlayer player,String id,int count,int max,int before,int after,String cause){
    if(before==after)return;
    Map<String,Object> data=Map.of("player",player(player),"item",Map.of("typeId",id,"count",count,"durability",Map.of("max",max,"remaining",after)),"previousRemaining",before,"remaining",after,"maxDurability",max,"cause",cause);
    emit(player.getServer(),"item",id,"onDurabilityChange",data);
    if(after==0)emit(player.getServer(),"item",id,"onBreak",data);
    if(after>before)emit(player.getServer(),"item",id,"onRepair",data);
  }
  static int wear(LivingEntity actor,ItemStack stack,int amount,EquipmentSlot slot,String cause){
    if(amount<=0||!stack.isDamageableItem()||actor.level().isClientSide)return 0;
    int max=stack.getMaxDamage(),before=max-stack.getDamageValue();
    String id=BuiltInRegistries.ITEM.getKey(stack.getItem()).toString();
    stack.hurtAndBreak(amount,actor,slot);
    int after=stack.isEmpty()?0:max-stack.getDamageValue();
    if(actor instanceof ServerPlayer player && queues.containsKey(player.getServer()))durabilityEvent(player,id,stack.getCount(),max,before,after,cause);
    return before-after;
  }
  private static ServerPlayer playerById(MinecraftServer server,String id){
    try{return server.getPlayerList().getPlayer(UUID.fromString(id));}catch(IllegalArgumentException e){return null;}
  }
  private static EquipmentSlot hand(String hand){
    return switch(hand){case "mainhand"->EquipmentSlot.MAINHAND;case "offhand"->EquipmentSlot.OFFHAND;default->throw new IllegalArgumentException("Invalid hand");};
  }
  public static String held(MinecraftServer server,String playerId,String hand){
    ServerPlayer player=playerById(server,playerId);
    if(player==null)return "";
    ItemStack stack=player.getItemBySlot(hand(hand));
    return stack.isEmpty()?"":gson.toJson(itemSnapshot(stack));
  }
  public static int changeHeld(MinecraftServer server,String playerId,String hand,int amount,boolean repair){
    ServerPlayer player=playerById(server,playerId);
    if(player==null||amount<=0)return 0;
    EquipmentSlot slot=hand(hand);ItemStack stack=player.getItemBySlot(slot);
    if(!stack.isDamageableItem()||!BuiltInRegistries.ITEM.getKey(stack.getItem()).getNamespace().equals(NAMESPACE))return 0;
    if(!repair)return wear(player,stack,amount,slot,"script");
    int max=stack.getMaxDamage(),previous=max-stack.getDamageValue();
    int actual=Math.min(amount,stack.getDamageValue());
    stack.setDamageValue(stack.getDamageValue()-actual);
    durabilityEvent(player,BuiltInRegistries.ITEM.getKey(stack.getItem()).toString(),stack.getCount(),max,previous,previous+actual,"repair");
    return actual;
  }
  static String blockId(BlockState state){return BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();}
  static Map<String,Object> snapshot(Level level,BlockState state,BlockPos pos) {
    return Map.of("typeId",blockId(state),"dimensionId",level.dimension().location().toString(),"x",pos.getX(),"y",pos.getY(),"z",pos.getZ());
  }
  static Map<String,String> player(ServerPlayer player) {
    return Map.of("id",player.getUUID().toString(),"name",player.getGameProfile().getName());
  }
  static Map<String,Object> entity(Entity entity){return Map.of("id",entity.getUUID().toString(),"typeId",BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toString());}
  static void projectile(Projectile projectile,String hook,Vec3 pos,Map<String,Object> extra){
    Map<String,Object> data=new HashMap<>(extra);data.put("projectile",entity(projectile));
    Entity owner=projectile.getOwner();if(owner!=null)data.put("source",entity(owner));
    data.put("location",Map.of("dimensionId",projectile.level().dimension().location().toString(),"x",pos.x,"y",pos.y,"z",pos.z));
    emit(projectile.level().getServer(),"projectile",BuiltInRegistries.ENTITY_TYPE.getKey(projectile.getType()).toString(),hook,data);
  }
  static void block(Level level,BlockState state,BlockPos pos,String hook,Map<String,Object> extra) {
    Map<String,Object> data=new HashMap<>(extra);data.put("block",snapshot(level,state,pos));
    emit(level.getServer(),"block",blockId(state),hook,data);
  }
  static void item(ServerPlayer player,ItemStack stack,String hook,Map<String,Object> extra) {
    String id=BuiltInRegistries.ITEM.getKey(stack.getItem()).toString();
    Map<String,Object> data=new HashMap<>(extra);data.put("player",player(player));data.put("item",itemSnapshot(stack));
    if(stack.getMaxStackSize()==1 && Set.of("onUse","onUseOnBlock","onHitEntity","onMineBlock").contains(hook)){
      ItemStack held=player.getItemBySlot(hand((String)extra.getOrDefault("hand","mainhand")));
      if(held.is(stack.getItem())){
        var component=net.minecraft.core.component.DataComponents.CUSTOM_DATA;
        String key=NAMESPACE+":instance";
        String token=held.getOrDefault(component,net.minecraft.world.item.component.CustomData.EMPTY).copyTag().getString(key);
        if(token.isEmpty()){
          String instance=UUID.randomUUID().toString();
          net.minecraft.world.item.component.CustomData.update(component,held,tag->tag.putString(key,instance));
          token=instance;
        }
        data.put("token",token);
      }
    }
    emit(player.getServer(),"item",id,hook,data);
  }
}`;

export function javaContentResources(c: Config, content: ContentDefinitions, files: Files) {
  for (const kind of ["axe", "pickaxe", "shovel", "hoe"]) {
    const values = content.blocks.filter(b => b.preferredTool === kind).map(b => c.id + ":" + b.id);
    if (values.length) files["data/minecraft/tags/block/mineable/" + kind + ".json"] = JSON.stringify({ replace: false, values });
  }
  const catalog = staticBlockCatalog(content.blocks);
  if (catalog.length) files[catalogPath(c.id)] = JSON.stringify(catalog);
  const base = "assets/" + c.id + "/",
    lang: Record<string, string> = {};
  const json = (path: string, data: object) => {
    files[path] = JSON.stringify(data, null, 2);
  };
  const texture = (path: string) =>
    c.id + ":" + path.replace(/^textures\//, "").replace(/\.png$/, "");
  for (const block of content.blocks) {
    const id = c.id + ":" + block.id;
    const combinations=blockCombinations(block);
    const models=new Map<string,string>();
    function model(value: typeof combinations[number]){
      const key=JSON.stringify([value.texture,value.model||null,value.model && value.materials]);
      let name=models.get(key);
      if(name)return name;
      name=models.size?block.id+"_rw_variant_"+models.size:block.id;
      models.set(key,name);
      const layer0 = texture(value.texture);
      if (block.plant) {
        json(base+"models/block/"+name+".json", {parent:"minecraft:block/"+block.plant,textures:{[block.plant]:layer0}});
      } else if (value.model) {
        const textures: Record<string,string> = { layer0, particle: layer0 };
        const layers = new Map([[layer0,"layer0"]]);
        const elements = javaItemElements(loadItemGeometry(c,value.model), [8,0,8], face => {
          const materials = value.materials;
          let entry = materials[face] ?? materials["*"];
          const seen = new Set<string>();
          while (typeof entry === "string") {
            if (seen.has(entry)) throw Error("Cyclic material alias on " + id + ": " + entry);
            seen.add(entry);
            entry = materials[entry];
          }
          const sprite = entry?.texture ? texture(entry.texture) : layer0;
          let key = layers.get(sprite);
          if (!key) {
            key = "layer" + layers.size;
            textures[key] = sprite;
            if (layers.size === 1) textures.particle = sprite;
            layers.set(sprite,key);
          }
          return "#" + key;
        });
        json(base+"models/block/"+name+".json", {parent:"minecraft:block/block",textures,elements});
      } else json(base+"models/block/"+name+".json", {parent:"minecraft:block/cube_all",textures:{all:layer0}});
      return name;
    }
    const initialModel=model(combinations[0]);
    json(base + "blockstates/" + block.id + ".json", {
      variants: Object.fromEntries(combinations.map(value=>[Object.entries(value.state).sort(([a],[b])=>a.localeCompare(b)).map(([name,value])=>name+"="+value).join(","),{model:c.id+":block/"+model(value)}])),
    });
    json(base + "models/item/" + block.id + ".json", { parent: c.id + ":block/" + initialModel });
    lang["block." + c.id + "." + block.id] = block.displayName ?? block.id;
    if (!block.loot && block.dropsSelf !== false)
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
  for (const projectile of content.projectiles ?? []) {
    const layer0 = texture(projectile.texture);
    const model = projectile.model;
    json(base + "models/item/rw_projectile_" + projectile.id + ".json", model
      ? { textures: { layer0, particle: layer0 }, elements: javaItemElements(loadItemGeometry(c, model)) }
      : { parent: "minecraft:item/generated", textures: { layer0 } });
  }
  const armorTags = new Map<string, string[]>();
  const toolTags=new Map<string,string[]>();
  const armorTagNames = {
    head: "head_armor",
    chest: "chest_armor",
    legs: "leg_armor",
    feet: "foot_armor",
  };
  for (const item of content.items) {
    const tool=toolProfile(item);
    if(tool){
      const tag=tool.kind==="sword"?"swords":tool.kind==="axe"?"axes":tool.kind==="hoe"?"hoes":tool.kind+"s";
      const values=toolTags.get(tag)??[];values.push(c.id+":"+item.id);toolTags.set(tag,values);
    }
    if(item.ranged){
      for(const tag of ["enchantable/"+item.ranged.kind,"enchantable/durability","enchantable/vanishing"]){
        const values=toolTags.get(tag)??[];values.push(c.id+":"+item.id);toolTags.set(tag,values);
      }
    }
    if(item.ranged?.appearance){
      const appearance=rangedAppearance(item)!,parent="minecraft:item/"+item.ranged.kind;
      const overrides=appearance.pulling.map((frame,index)=>{
        const name=item.id+"_rw_pull_"+index;
        json(base+"models/item/"+name+".json",{parent,textures:{layer0:texture(frame)}});
        return {predicate:{[c.id+":pulling"]:1,[c.id+":pull"]:index/appearance.pulling.length},model:c.id+":item/"+name};
      });
      if(appearance.loaded){
        const name=item.id+"_rw_loaded";
        json(base+"models/item/"+name+".json",{parent,textures:{layer0:texture(appearance.loaded)}});
        overrides.push({predicate:{[c.id+":loaded"]:1},model:c.id+":item/"+name});
      }
      json(base+"models/item/"+item.id+".json",{parent,textures:{layer0:texture(item.texture)},overrides});
    } else if (item.model) {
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
        parent: (item.handEquipped??!!tool) ? "minecraft:item/handheld" : "minecraft:item/generated",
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
  for (const [tag, values] of [...armorTags,...toolTags])
    json("data/minecraft/tags/item/" + tag + ".json", { replace: false, values });
  for (const tab of content.creativePlan?.tabs ?? []) lang["itemGroup." + c.id + "." + tab.id] = tab.title;
  if (Object.keys(lang).length) json(base + "lang/en_us.json", lang);
}
