import { javaStatusOperations } from "./status.mts";
/** Compiled with each loader's actual game dependencies, then called by the V8 host. */
export function javaGameSource(modId: string) { return `package rimeweave.mod_${modId};
import com.google.gson.*;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.Container;
import net.minecraft.world.effect.MobEffectInstance;
import net.minecraft.world.entity.*;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.saveddata.SavedData;
import net.minecraft.world.phys.*;
import net.minecraft.world.phys.shapes.CollisionContext;

public final class GameAccess {
  private static final Gson GSON = new Gson();
  private static final String DATA_ID = "${modId}_rimeweave_data";
  private static final class Data extends SavedData {
    final CompoundTag values;
    Data(){values=new CompoundTag();}
    Data(CompoundTag tag, HolderLookup.Provider provider){values=tag.copy();}
    @Override public CompoundTag save(CompoundTag tag,HolderLookup.Provider provider){return values.copy();}
  }
  private static Data data(MinecraftServer server){return server.overworld().getDataStorage().computeIfAbsent(new SavedData.Factory<>(Data::new,Data::new,null),DATA_ID);}
  private static String str(JsonObject a,String name){return a.has(name)&&!a.get(name).isJsonNull()?a.get(name).getAsString():null;}
  private static double num(JsonObject a,String name){return a.get(name).getAsDouble();}
  private static int integer(JsonObject a,String name,int fallback){return a.has(name)?a.get(name).getAsInt():fallback;}
  private static boolean bool(JsonObject a,String name,boolean fallback){return a.has(name)?a.get(name).getAsBoolean():fallback;}
  private static Vec3 vector(JsonObject a){return new Vec3(num(a,"x"),num(a,"y"),num(a,"z"));}
  private static Map<String,Double> point(Vec3 v){return Map.of("x",v.x,"y",v.y,"z",v.z);}
  private static Map<String,Integer> point(BlockPos p){return Map.of("x",p.getX(),"y",p.getY(),"z",p.getZ());}
  private static ServerLevel level(MinecraftServer server,String id){return Objects.requireNonNull(server.getLevel(switch(id){case "overworld"->Level.OVERWORLD;case "nether"->Level.NETHER;case "end"->Level.END;default->throw new IllegalArgumentException("Unknown dimension: "+id); }));}
  private static String dimension(Level level){if(level.dimension().equals(Level.OVERWORLD))return "overworld";if(level.dimension().equals(Level.NETHER))return "nether";if(level.dimension().equals(Level.END))return "end";throw new IllegalStateException("Unsupported dimension: "+level.dimension().location());}
  private static Entity find(MinecraftServer server,String id){UUID uuid=UUID.fromString(id);for(ServerLevel level:server.getAllLevels()){Entity entity=level.getEntity(uuid);if(entity!=null)return entity;}return null;}
  private static Entity require(MinecraftServer server,String id){return Objects.requireNonNull(find(server,id),"Entity no longer loaded: "+id);}
  static Map<String,String> identity(Entity entity){Map<String,String> result=new HashMap<>();result.put("id",entity.getStringUUID());result.put("typeId",BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toString());if(entity instanceof ServerPlayer player)result.put("name",player.getGameProfile().getName());return result;}
  private static Container inventory(Entity entity){if(entity instanceof ServerPlayer player)return player.getInventory();if(entity instanceof Container container)return container;return null;}
  private static Map<String,Object> snapshot(Entity entity){Map<String,Object> result=new HashMap<>();result.put("position",point(entity.position()));result.put("velocity",point(entity.getDeltaMovement()));result.put("viewDirection",point(entity.getViewVector(1)));result.put("dimension",dimension(entity.level()));result.put("alive",entity.isAlive());if(entity instanceof LivingEntity living){result.put("health",living.getHealth());result.put("maxHealth",living.getMaxHealth());}Container inventory=inventory(entity);if(inventory!=null)result.put("inventorySize",inventory.getContainerSize());return result;}
  private static Object stackInfo(ItemStack stack){if(stack.isEmpty())return null;Map<String,Object> result=new HashMap<>();result.put("typeId",BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());result.put("count",stack.getCount());if(stack.isDamageableItem())result.put("durability",Map.of("max",stack.getMaxDamage(),"remaining",stack.getMaxDamage()-stack.getDamageValue()));return result;}
  private static Container inventoryAt(MinecraftServer server,JsonObject a){String id=str(a,"id");if(id!=null)return inventory(require(server,id));ServerLevel level=level(server,str(a,"dimension"));BlockPos pos=BlockPos.containing(vector(a.getAsJsonObject("position")));if(!level.hasChunkAt(pos))return null;return level.getBlockEntity(pos) instanceof Container container?container:null;}
  private static int insertionSize(Container c){return c instanceof net.minecraft.world.entity.player.Inventory?36:c.getContainerSize();}
  private static int insert(Container dest,ItemStack remainder){
    int size=insertionSize(dest);
    for(int i=0;i<size&&!remainder.isEmpty();i++){ItemStack current=dest.getItem(i);if(!current.isEmpty()&&ItemStack.isSameItemSameComponents(current,remainder)&&dest.canPlaceItem(i,remainder)){int count=Math.min(remainder.getCount(),Math.min(current.getMaxStackSize(),dest.getMaxStackSize())-current.getCount());if(count>0){current.grow(count);remainder.shrink(count);}}}
    for(int i=0;i<size&&!remainder.isEmpty();i++)if(dest.getItem(i).isEmpty()&&dest.canPlaceItem(i,remainder)){int count=Math.min(remainder.getCount(),Math.min(remainder.getMaxStackSize(),dest.getMaxStackSize()));dest.setItem(i,remainder.copyWithCount(count));remainder.shrink(count);}
    dest.setChanged();return remainder.getCount();
  }
  private static ItemStack stack(JsonObject value){if(value==null)return ItemStack.EMPTY;ResourceLocation id=ResourceLocation.parse(str(value,"typeId"));if(!BuiltInRegistries.ITEM.containsKey(id))throw new IllegalArgumentException("Unknown item: "+id);ItemStack result=new ItemStack(BuiltInRegistries.ITEM.get(id),value.get("count").getAsInt());if(result.getCount()>result.getMaxStackSize())throw new IllegalArgumentException("Stack exceeds native limit");return result;}
  private static Map<String,Object> block(ServerLevel level,BlockPos pos){if(!level.hasChunkAt(pos))return null;BlockState state=level.getBlockState(pos);Map<String,Object> properties=new HashMap<>();for(Property<?> property:state.getProperties()){Object value=state.getValue(property);properties.put(property.getName(),value instanceof Number||value instanceof Boolean?value:value.toString().toLowerCase(Locale.ROOT));}return Map.of("typeId",BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString(),"position",point(pos),"states",properties);}
  private static LivingEntity living(Entity e){if(e instanceof LivingEntity living)return living;throw new IllegalStateException("Entity has no health or effects");}
  ${javaStatusOperations}
  private static Object action(MinecraftServer server,String op,JsonObject a){
    if(op.equals("status.tick"))return server.overworld().getGameTime();
    String id=str(a,"id");
    if(op.equals("entity.find")){Entity entity=find(server,id);return entity==null?null:identity(entity);}
    if(op.startsWith("data.")){
      Data data=data(server);String key=(id==null?"world":id)+":"+str(a,"key");
      if(op.equals("data.get"))return data.values.contains(key)?data.values.getString(key):null;
      if(id!=null)require(server,id);
      String value=str(a,"value");if(value==null)data.values.remove(key);else data.values.putString(key,value);data.setDirty();return null;
    }
    if(op.startsWith("dimension.")){
      ServerLevel level=level(server,str(a,"dimension"));
      switch(op){
        case "dimension.entities":{
          String wanted=str(a,"typeId");Vec3 origin=a.has("location")?vector(a.getAsJsonObject("location")):null;Double radius=a.has("radius")?num(a,"radius"):null;
          Iterable<Entity> entries=radius==null?level.getAllEntities():level.getEntities((Entity)null,new AABB(origin,origin).inflate(radius),e->true);
          List<Map<String,String>> result=new ArrayList<>();for(Entity e:entries)if(!e.isRemoved()&&(wanted==null||BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString().equals(wanted))&&(radius==null||e.position().distanceToSqr(origin)<=radius*radius))result.add(identity(e));return result;
        }
        case "dimension.spawn":{EntityType<?> type=EntityType.byString(str(a,"typeId")).orElseThrow();Entity e=Objects.requireNonNull(type.create(level));Vec3 pos=vector(a.getAsJsonObject("position"));e.moveTo(pos.x,pos.y,pos.z);if(!level.addFreshEntity(e))throw new IllegalStateException("Spawn rejected");return identity(e);}
        case "dimension.block":return block(level,BlockPos.containing(vector(a.getAsJsonObject("position"))));
        case "dimension.setBlock":{BlockPos pos=BlockPos.containing(vector(a.getAsJsonObject("position")));if(!level.hasChunkAt(pos))throw new IllegalStateException("Chunk not loaded");ResourceLocation name=ResourceLocation.parse(str(a,"typeId"));if(!BuiltInRegistries.BLOCK.containsKey(name))throw new IllegalArgumentException("Unknown block: "+name);BlockState state=BuiltInRegistries.BLOCK.get(name).defaultBlockState();if(a.has("states")){for(var entry:a.getAsJsonObject("states").entrySet()){Property<?> property=state.getBlock().getStateDefinition().getProperty(entry.getKey());if(property==null)throw new IllegalArgumentException("Unknown block state: "+entry.getKey());state=withValue(state,property,entry.getValue().getAsString());}}level.setBlockAndUpdate(pos,state);return null;}
        case "dimension.raycastBlock":{Vec3 start=vector(a.getAsJsonObject("origin")),end=start.add(vector(a.getAsJsonObject("direction")).scale(num(a,"distance")));BlockHitResult hit=level.clip(new ClipContext(start,end,ClipContext.Block.COLLIDER,ClipContext.Fluid.NONE,CollisionContext.empty()));if(hit.getType()==HitResult.Type.MISS)return null;return Map.of("position",point(hit.getLocation()),"distance",start.distanceTo(hit.getLocation()),"block",block(level,hit.getBlockPos()));}
        case "dimension.raycastEntities":{Vec3 start=vector(a.getAsJsonObject("origin")),end=start.add(vector(a.getAsJsonObject("direction")).scale(num(a,"distance")));List<Map<String,Object>> result=new ArrayList<>();for(Entity e:level.getEntities((Entity)null,new AABB(start,end).inflate(1),Entity::isPickable)){AABB box=e.getBoundingBox().inflate(e.getPickRadius());Optional<Vec3> hit=box.contains(start)?Optional.of(start):box.clip(start,end);hit.ifPresent(p->result.add(Map.of("entity",identity(e),"position",point(p),"distance",start.distanceTo(p))));}return result;}
      }
    }
    if(op.startsWith("inventory.")){
      Container container=inventoryAt(server,a);if(op.equals("inventory.size"))return container==null?null:container.getContainerSize();Objects.requireNonNull(container,"Inventory unavailable");
      int slot=integer(a,"slot",0);
      switch(op){
        case "inventory.get":return stackInfo(container.getItem(slot));
        case "inventory.set":container.setItem(slot,a.get("stack").isJsonNull()?ItemStack.EMPTY:stack(a.getAsJsonObject("stack")));container.setChanged();return null;
        case "inventory.add":return insert(container,stack(a.getAsJsonObject("stack")));
        case "inventory.transfer":{Container dest=Objects.requireNonNull(inventoryAt(server,a.getAsJsonObject("target")),"Target inventory unavailable");if(container==dest)return 0;ItemStack original=container.getItem(slot);if(original.isEmpty())return 0;int before=original.getCount(),left=insert(dest,original.copy());int moved=before-left;if(moved>0){container.removeItem(slot,moved);container.setChanged();}return moved;}
        default:throw new IllegalArgumentException("Unknown inventory operation: "+op);
      }
    }
    Entity e=require(server,id);
    if(op.startsWith("attribute.")||op.startsWith("effect.")||op.startsWith("enchantment.")){if(!(e instanceof LivingEntity living))return null;return statusOperation(server,living,op,a);}
    switch(op){
      case "entity.snapshot":return snapshot(e);
      case "entity.health":{LivingEntity living=living(e);living.setHealth((float)Math.min(num(a,"value"),living.getMaxHealth()));return null;}
      case "entity.velocity":e.setDeltaMovement(vector(a.getAsJsonObject("value")));e.hurtMarked=true;return null;
      case "entity.impulse":e.setDeltaMovement(e.getDeltaMovement().add(vector(a.getAsJsonObject("value"))));e.hurtMarked=true;return null;
      case "entity.teleport":{JsonObject location=a.getAsJsonObject("location");Vec3 pos=vector(location);e.teleportTo(level(server,str(location,"dimension")),pos.x,pos.y,pos.z,Set.of(),e.getYRot(),e.getXRot());return null;}
      case "entity.damage":{Entity source=str(a,"source")==null?null:require(server,str(a,"source"));var damage=e.damageSources();var cause=switch(str(a,"cause")){case "melee"->source instanceof LivingEntity living?damage.mobAttack(living):damage.generic();case "projectile"->source==null?damage.generic():damage.thrown(source,source);case "magic"->source==null?damage.magic():damage.indirectMagic(source,source);case "fire"->damage.onFire();case "fall"->damage.fall();case "explosion"->damage.explosion(source,source);default->source instanceof LivingEntity living?damage.mobAttack(living):damage.generic();};String custom=str(a,"damageType");if(custom!=null){var key=net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.DAMAGE_TYPE,ResourceLocation.parse(custom));var holder=server.registryAccess().registryOrThrow(net.minecraft.core.registries.Registries.DAMAGE_TYPE).getHolderOrThrow(key);cause=new net.minecraft.world.damagesource.DamageSource(holder,source);}return e.hurt(cause,(float)num(a,"amount"));}
      case "entity.addEffect","entity.removeEffect":{var effect=BuiltInRegistries.MOB_EFFECT.getHolder(ResourceLocation.parse(str(a,"typeId"))).orElseThrow();if(op.equals("entity.removeEffect"))living(e).removeEffect(effect);else living(e).addEffect(new MobEffectInstance(effect,integer(a,"duration",1),integer(a,"amplifier",0),false,bool(a,"showParticles",true)));return null;}
      case "entity.remove":if(e instanceof ServerPlayer)throw new IllegalArgumentException("Players cannot be removed");e.discard();return null;
      default:throw new IllegalArgumentException("Unknown game operation: "+op);
    }
  }
  public static String invoke(MinecraftServer server,String operation,String args){return GSON.toJson(action(server,operation,JsonParser.parseString(args).getAsJsonObject()));}
  private static <T extends Comparable<T>> BlockState withValue(BlockState state,Property<T> property,String value){return state.setValue(property,property.getValue(value).orElseThrow(()->new IllegalArgumentException("Invalid block state value: "+value)));}
}
`; }

export function javaGameEventsSource(id:string,target:"fabric"|"neoforge") {return `package rimeweave.mod_${id};
import java.util.*;
import java.util.function.BiFunction;
import com.google.gson.Gson;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.damagesource.DamageSource;
${target==="fabric"?`import net.fabricmc.fabric.api.entity.event.v1.ServerLivingEntityEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerEntityEvents;`:`import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.entity.EntityJoinLevelEvent;
import net.neoforged.neoforge.event.entity.EntityLeaveLevelEvent;
import net.neoforged.neoforge.event.entity.living.*;`}
public final class GameEvents {
  private static final Gson GSON=new Gson();
  private static boolean send(BiFunction<Object,String[],Boolean> dispatch,Entity entity,String event,Map<String,Object> data){if(!(entity.level() instanceof ServerLevel level))return false;return dispatch.apply(level.getServer(),new String[]{event,GSON.toJson(data)});}
  private static Map<String,Object> damage(Entity entity,DamageSource source,Float amount){Map<String,Object> data=new HashMap<>();data.put("entity",GameAccess.identity(entity));data.put("cause",source.getMsgId());if(source.getEntity()!=null)data.put("source",GameAccess.identity(source.getEntity()));if(amount!=null)data.put("amount",amount);return data;}
  public static void register(BiFunction<Object,String[],Boolean> dispatch){
    ${target==="fabric"?`
    ServerLivingEntityEvents.ALLOW_DAMAGE.register((entity,source,amount)->!send(dispatch,entity,"entity.hurt.before",damage(entity,source,amount)));
    ServerLivingEntityEvents.AFTER_DAMAGE.register((entity,source,base,amount,blocked)->send(dispatch,entity,"entity.hurt.after",damage(entity,source,amount)));
    ServerLivingEntityEvents.AFTER_DEATH.register((entity,source)->send(dispatch,entity,"entity.death",damage(entity,source,null)));
    ServerEntityEvents.ENTITY_LOAD.register((entity,level)->send(dispatch,entity,"entity.load",Map.of("entity",GameAccess.identity(entity))));
    ServerEntityEvents.ENTITY_UNLOAD.register((entity,level)->send(dispatch,entity,"entity.unload",Map.of("entity",GameAccess.identity(entity))));`: `
    NeoForge.EVENT_BUS.addListener(LivingIncomingDamageEvent.class,event->{if(send(dispatch,event.getEntity(),"entity.hurt.before",damage(event.getEntity(),event.getSource(),event.getAmount())))event.setCanceled(true);});
    NeoForge.EVENT_BUS.addListener(LivingDamageEvent.Post.class,event->send(dispatch,event.getEntity(),"entity.hurt.after",damage(event.getEntity(),event.getSource(),event.getNewDamage())));
    NeoForge.EVENT_BUS.addListener(LivingDeathEvent.class,event->send(dispatch,event.getEntity(),"entity.death",damage(event.getEntity(),event.getSource(),null)));
    NeoForge.EVENT_BUS.addListener(EntityJoinLevelEvent.class,event->{send(dispatch,event.getEntity(),"entity.load",Map.of("entity",GameAccess.identity(event.getEntity())));if(!event.loadedFromDisk())send(dispatch,event.getEntity(),"entity.spawn",Map.of("entity",GameAccess.identity(event.getEntity())));});
    NeoForge.EVENT_BUS.addListener(EntityLeaveLevelEvent.class,event->send(dispatch,event.getEntity(),"entity.unload",Map.of("entity",GameAccess.identity(event.getEntity()))));`}
  }
}`;}
