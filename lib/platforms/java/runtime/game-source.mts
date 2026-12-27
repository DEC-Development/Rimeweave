import { javaStatusOperations } from "../content/status.mts";
/** Compiled with each loader's actual game dependencies, then called by the Jvm host. */
import { captureBlocksSource } from "../render/render-source.mts";
export function javaGameSource(modId: string, playerMotions=false, rendering=false, fabricViews=false, fogs=false, choices=false) { return `package rimeweave.mod_${modId};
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
import net.minecraft.world.entity.ai.attributes.Attributes;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.saveddata.SavedData;
import net.minecraft.world.phys.*;
import net.minecraft.world.phys.shapes.CollisionContext;

public final class GameAccess {
  // Java 1.21.1 exposes cooldowns per item. Keep each category on one common deadline.
  private record Cooldown(int end, List<net.minecraft.world.item.Item> items){}
  private static final Map<ServerPlayer,Map<String,Cooldown>> groups=new WeakHashMap<>();
  static void cooldown(ServerPlayer p,String group,List<net.minecraft.world.item.Item> items,int ticks){
    for(var item:items)if(ticks>0)p.getCooldowns().addCooldown(item,ticks);else p.getCooldowns().removeCooldown(item);
    groups.computeIfAbsent(p,k->new HashMap<>()).put(group,new Cooldown(p.tickCount+ticks,items));
  }
  public interface ViewerVisuals {
    float rwVisual(String key);
    void rwSetVisual(String key,float value);
    void rwOverride(ServerPlayer viewer, String key, Float value);
  }
  public interface Animated { long rimeweaveStateAge(); }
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
  static Map<String,Double> point(Vec3 v){return Map.of("x",v.x,"y",v.y,"z",v.z);}
  private static Map<String,Integer> point(BlockPos p){return Map.of("x",p.getX(),"y",p.getY(),"z",p.getZ());}
  public static ServerLevel level(MinecraftServer server,String id){return Objects.requireNonNull(server.getLevel(switch(id){case "overworld"->Level.OVERWORLD;case "nether"->Level.NETHER;case "end"->Level.END;default->net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.DIMENSION,ResourceLocation.parse(id)); }));}
  static String dimension(Level level){if(level.dimension().equals(Level.OVERWORLD))return "overworld";if(level.dimension().equals(Level.NETHER))return "nether";if(level.dimension().equals(Level.END))return "end";return level.dimension().location().toString();}
  private static Entity find(MinecraftServer server,String id){UUID uuid=UUID.fromString(id);for(ServerLevel level:server.getAllLevels()){Entity entity=level.getEntity(uuid);if(entity!=null)return entity;}return null;}
  private static Entity require(MinecraftServer server,String id){return Objects.requireNonNull(find(server,id),"Entity no longer loaded: "+id);}
  static Map<String,String> identity(Entity entity){Map<String,String> result=new HashMap<>();result.put("id",entity.getStringUUID());result.put("typeId",BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toString());if(entity instanceof ServerPlayer player)result.put("name",player.getGameProfile().getName());return result;}
  private static Container inventory(Entity entity){if(entity instanceof ServerPlayer player)return player.getInventory();if(entity instanceof Container container)return container;return null;}
  private static Map<String,Object> snapshot(Entity entity){Map<String,Object> result=new HashMap<>();result.put("position",point(entity.position()));result.put("velocity",point(entity.getDeltaMovement()));result.put("viewDirection",point(entity.getViewVector(1)));result.put("dimension",dimension(entity.level()));result.put("alive",entity.isAlive());if(entity instanceof LivingEntity living){result.put("health",living.getHealth());result.put("maxHealth",living.getMaxHealth());}Container inventory=inventory(entity);if(inventory!=null)result.put("inventorySize",insertionSize(inventory));return result;}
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
    if(op.startsWith("itemData.")){
      ServerPlayer player=(ServerPlayer)require(server,id);
      ItemStack stack="offhand".equals(str(a,"hand"))?player.getOffhandItem():player.getMainHandItem();
      String token=str(a,"token");
      var component=net.minecraft.core.component.DataComponents.CUSTOM_DATA;
      var tag=stack.getOrDefault(component,net.minecraft.world.item.component.CustomData.EMPTY).copyTag();
      boolean held=BuiltInRegistries.ITEM.getKey(stack.getItem()).toString().equals(str(a,"typeId"))
        && (token==null?stack.getMaxStackSize()>1:token.equals(tag.getString("${modId}:instance")));
      if(op.equals("itemData.valid"))return held;
      if(!held||token==null)throw new IllegalStateException("Item no longer held");
      String key="${modId}:data."+str(a,"key");
      if(op.equals("itemData.get"))return tag.contains(key)?tag.getString(key):null;
      String encoded=str(a,"value");net.minecraft.world.item.component.CustomData.update(component,stack,value->{if(encoded==null)value.remove(key);else value.putString(key,encoded);});
      return null;
    }
    if(op.startsWith("data.")){
      Data data=data(server);String key=(id==null?"world":id)+":"+str(a,"key");
      if(op.equals("data.get"))return data.values.contains(key)?data.values.getString(key):null;
      if(id!=null)require(server,id);
      String value=str(a,"value");if(value==null)data.values.remove(key);else data.values.putString(key,value);data.setDirty();return null;
    }
    if(op.startsWith("blockData.")){
      ServerLevel world=level(server,str(a,"dimension"));BlockPos pos=BlockPos.containing(vector(a.getAsJsonObject("position")));
      var block=world.hasChunkAt(pos)?world.getBlockEntity(pos):null;
      if(op.equals("blockData.type"))return block instanceof RWBlockData?BuiltInRegistries.BLOCK.getKey(block.getBlockState().getBlock()).toString():null;
      if(!(block instanceof RWBlockData holder)||!BuiltInRegistries.BLOCK.getKey(block.getBlockState().getBlock()).toString().equals(str(a,"typeId")))throw new IllegalStateException("Block entity no longer available");
      String key=str(a,"key");CompoundTag values=holder.rwData();if(op.equals("blockData.get"))return values.contains(key)?values.getString(key):null;
      String value=str(a,"value");if(value==null)values.remove(key);else values.putString(key,value);block.setChanged();return null;
    }
    if(op.startsWith("dimension.")){
      ServerLevel level=level(server,str(a,"dimension"));
      switch(op){
        case "dimension.sound":{
          Vec3 pos=vector(a.getAsJsonObject("position"));
          var key=ResourceLocation.parse(str(a,"sound"));
          level.playSound(null,pos.x,pos.y,pos.z,BuiltInRegistries.SOUND_EVENT.getOptional(key).orElseThrow(),net.minecraft.sounds.SoundSource.NEUTRAL,a.has("volume")?a.get("volume").getAsFloat():1f,a.has("pitch")?a.get("pitch").getAsFloat():1f);
          return null;
        }
        case "dimension.entities":{
          String wanted=str(a,"typeId");Vec3 origin=a.has("location")?vector(a.getAsJsonObject("location")):null;Double radius=a.has("radius")?num(a,"radius"):null;
          Iterable<Entity> entries=radius==null?level.getAllEntities():level.getEntities((Entity)null,new AABB(origin,origin).inflate(radius),e->true);
          List<Map<String,String>> result=new ArrayList<>();for(Entity e:entries)if(!e.isRemoved()&&(wanted==null||BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString().equals(wanted))&&(radius==null||e.position().distanceToSqr(origin)<=radius*radius))result.add(identity(e));return result;
        }
        case "dimension.spawn":{EntityType<?> type=EntityType.byString(str(a,"typeId")).orElseThrow();Entity e=Objects.requireNonNull(type.create(level));Vec3 pos=vector(a.getAsJsonObject("position"));e.moveTo(pos.x,pos.y,pos.z);if(str(a,"owner")!=null){
          Entity owner=require(server,str(a,"owner"));
          if(e instanceof net.minecraft.world.entity.projectile.Projectile shot)shot.setOwner(owner);
          if(e instanceof net.minecraft.world.entity.projectile.EvokerFangs fangs && owner instanceof LivingEntity caster)fangs.setOwner(caster);
          if(e instanceof Mob child && owner instanceof Mob caster)child.setTarget(caster.getTarget());
        }if(!level.addFreshEntity(e))throw new IllegalStateException("Spawn rejected");return identity(e);}
        ${rendering ? captureBlocksSource : ""}
        case "dimension.weather":{
          String weather=str(a,"weather");boolean clear="clear".equals(weather),thunder="thunder".equals(weather);
          int ticks=thunder?3600+level.random.nextInt(12001):12000+level.random.nextInt(clear?168001:12001);
          server.overworld().setWeatherParameters(clear?ticks:0,clear?0:ticks,!clear,thunder);return null;
        }
        case "dimension.rainingAt":return level.isRainingAt(BlockPos.containing(vector(a.getAsJsonObject("position"))));
        case "dimension.timeOfDay":return Math.floorMod(level.getDayTime(),24000);
        case "dimension.destroyBlock":{BlockPos pos=BlockPos.containing(vector(a.getAsJsonObject("position")));return level.hasChunkAt(pos)&&level.destroyBlock(pos,true);}
        case "dimension.block":return block(level,BlockPos.containing(vector(a.getAsJsonObject("position"))));
        case "dimension.redstone":return level.getBestNeighborSignal(BlockPos.containing(vector(a.getAsJsonObject("position"))));
        case "dimension.setBlock":{BlockPos pos=BlockPos.containing(vector(a.getAsJsonObject("position")));if(!level.hasChunkAt(pos))throw new IllegalStateException("Chunk not loaded");ResourceLocation name=ResourceLocation.parse(str(a,"typeId"));if(!BuiltInRegistries.BLOCK.containsKey(name))throw new IllegalArgumentException("Unknown block: "+name);BlockState state=BuiltInRegistries.BLOCK.get(name).defaultBlockState();if(a.has("states")){for(var entry:a.getAsJsonObject("states").entrySet()){Property<?> property=state.getBlock().getStateDefinition().getProperty(entry.getKey());if(property==null)throw new IllegalArgumentException("Unknown block state: "+entry.getKey());state=withValue(state,property,entry.getValue().getAsString());}}level.setBlockAndUpdate(pos,state);return null;}
        case "dimension.raycastBlock":{Vec3 start=vector(a.getAsJsonObject("origin")),end=start.add(vector(a.getAsJsonObject("direction")).scale(num(a,"distance")));BlockHitResult hit=level.clip(new ClipContext(start,end,ClipContext.Block.COLLIDER,ClipContext.Fluid.NONE,CollisionContext.empty()));if(hit.getType()==HitResult.Type.MISS)return null;return Map.of("position",point(hit.getLocation()),"distance",start.distanceTo(hit.getLocation()),"block",block(level,hit.getBlockPos()));}
        case "dimension.raycastEntities":{Vec3 start=vector(a.getAsJsonObject("origin")),end=start.add(vector(a.getAsJsonObject("direction")).scale(num(a,"distance")));List<Map<String,Object>> result=new ArrayList<>();for(Entity e:level.getEntities((Entity)null,new AABB(start,end).inflate(1),Entity::isPickable)){AABB box=e.getBoundingBox().inflate(e.getPickRadius());Optional<Vec3> hit=box.contains(start)?Optional.of(start):box.clip(start,end);hit.ifPresent(p->result.add(Map.of("entity",identity(e),"position",point(p),"distance",start.distanceTo(p))));}return result;}
      }
    }
    if(op.startsWith("inventory.")){
      Container container=inventoryAt(server,a);if(op.equals("inventory.size"))return container==null?null:insertionSize(container);Objects.requireNonNull(container,"Inventory unavailable");
      int slot=integer(a,"slot",0);
      switch(op){
        case "inventory.has":
        case "inventory.take":{
          ItemStack target=stack(a.getAsJsonObject("stack"));
          int remaining=target.getCount();
          Map<Integer,Integer> slots=new LinkedHashMap<>();
          for(int i=0;i<insertionSize(container)&&remaining>0;i++){
            ItemStack current=container.getItem(i);
            if(!current.is(target.getItem()))continue;
            int amount=Math.min(remaining,current.getCount());
            slots.put(i,amount);remaining-=amount;
          }
          if(remaining>0)return false;
          if(op.equals("inventory.take")){slots.forEach((index,amount)->container.removeItem(index,amount));container.setChanged();}
          return true;
        }
        case "inventory.exchange":{
          Map<Integer,ItemStack> before=new LinkedHashMap<>(),after=new LinkedHashMap<>();
          for(JsonElement element:a.getAsJsonArray("edits")){
            JsonObject edit=element.getAsJsonObject(),input=edit.getAsJsonObject("input");
            int index=integer(edit,"slot",-1),count=integer(input,"count",1);
            ItemStack old=container.getItem(index);
            if(old.isEmpty()||old.getCount()<count||!BuiltInRegistries.ITEM.getKey(old.getItem()).toString().equals(str(input,"typeId")))return false;
            int left=old.getCount()-count;
            ItemStack next=old.copyWithCount(left);
            if(!edit.get("result").isJsonNull()){
              if(left!=0)return false;
              next=stack(edit.getAsJsonObject("result"));
              if(!container.canPlaceItem(index,next)||next.getCount()>Math.min(next.getMaxStackSize(),container.getMaxStackSize()))return false;
            }
            before.put(index,old.copy());
            after.put(index,next);
          }
          try{after.forEach(container::setItem);container.setChanged();}
          catch(RuntimeException error){before.forEach(container::setItem);container.setChanged();throw error;}
          return true;
        }
        case "inventory.get":return stackInfo(container.getItem(slot));
        case "inventory.set":container.setItem(slot,a.get("stack").isJsonNull()?ItemStack.EMPTY:stack(a.getAsJsonObject("stack")));container.setChanged();return null;
        case "inventory.add":return insert(container,stack(a.getAsJsonObject("stack")));
        case "inventory.transfer":{Container dest=Objects.requireNonNull(inventoryAt(server,a.getAsJsonObject("target")),"Target inventory unavailable");if(container==dest)return 0;ItemStack original=container.getItem(slot);if(original.isEmpty())return 0;int before=original.getCount(),left=insert(dest,original.copy());int moved=before-left;if(moved>0){container.removeItem(slot,moved);container.setChanged();}return moved;}
        default:throw new IllegalArgumentException("Unknown inventory operation: "+op);
      }
    }
    Entity e=require(server,id);
    if(op.startsWith("player.")){
      if(!(e instanceof ServerPlayer p))throw new IllegalArgumentException("Expected a player");
      return playerOperation(p,op,a);
    }
    if(op.equals("entity.visual.apply")){
      if(!(e instanceof ViewerVisuals visuals))throw new IllegalArgumentException("Entity has no visual channels");
      for(var entry:a.getAsJsonObject("patch").entrySet())visuals.rwSetVisual(entry.getKey(),entry.getValue().getAsFloat());
      return null;
    }
    if(op.equals("entity.visual.supported"))return e instanceof ViewerVisuals;
    if(op.equals("entity.visual.set")){
      if(!(e instanceof ViewerVisuals visuals))throw new IllegalArgumentException("Entity has no viewer visuals");
      JsonElement value=a.get("value");
      Float next=null;
      if(!value.isJsonNull())next=value.getAsJsonPrimitive().isBoolean()?(value.getAsBoolean()?1f:0f):value.getAsFloat();
      visuals.rwOverride((ServerPlayer)require(server,str(a,"viewer")),str(a,"key"),next);
      return null;
    }
    if(op.equals("entity.eye"))return point(e.getEyePosition());
    if(op.startsWith("attribute.")||op.startsWith("effect.")||op.startsWith("enchantment.")){if(!(e instanceof LivingEntity living))return null;return statusOperation(server,living,op,a);}
    switch(op){
      case "entity.pose":return Map.of("position",point(e.position()),"onGround",e.onGround(),"yaw",e instanceof LivingEntity living?living.yBodyRot:e.getYRot(),"age",e instanceof Animated animated?animated.rimeweaveStateAge():0L);
      case "entity.rotation.get":return Map.of("pitch",e.getXRot(),"yaw",e.getYRot());
      case "entity.rotation.set":{
        float pitch=(float)num(a,"pitch"),yaw=(float)num(a,"yaw");
        if(e instanceof ServerPlayer player)player.connection.teleport(player.getX(),player.getY(),player.getZ(),yaw,pitch);
        else {e.setXRot(pitch);e.setYRot(yaw);e.setYHeadRot(yaw);e.setYBodyRot(yaw);}
        return null;
      }
      case "entity.equip":{
        if(!(e instanceof LivingEntity living))return false;
        living.setItemSlot(EquipmentSlot.byName(str(a,"slot")),stack(a.getAsJsonObject("stack")));
        return true;
      }
      case "entity.explode":{
        var interaction=!a.get("breaksBlocks").getAsBoolean()?Level.ExplosionInteraction.NONE:
          a.get("mobGriefing").getAsBoolean()?Level.ExplosionInteraction.MOB:Level.ExplosionInteraction.TNT;
        e.level().explode(e,e.getX(),e.getY(),e.getZ(),a.get("power").getAsFloat(),a.get("fire").getAsBoolean(),interaction);
        return null;
      }
      case "entity.tags":return e.getTags().stream().sorted().toList();
      case "entity.tag.add":return e.addTag(str(a,"tag"));
      case "entity.tag.remove":return e.removeTag(str(a,"tag"));
      case "entity.body":{
        var scale=e instanceof LivingEntity living?living.getAttribute(Attributes.SCALE):null;
        var modifier=scale==null?null:scale.getModifier(ResourceLocation.fromNamespaceAndPath("${modId}","player_scale"));
        boolean animal=e instanceof net.minecraft.world.entity.animal.Animal
          || e instanceof net.minecraft.world.entity.animal.WaterAnimal
          || e instanceof net.minecraft.world.entity.ambient.AmbientCreature;
        return Map.of("position",point(e.position()),"previous",point(new Vec3(e.xo,e.yo,e.zo)),
          "width",e.getBbWidth(),"height",e.getBbHeight(),"factor",modifier==null?1:1+modifier.amount(),"animal",animal);
      }
      case "entity.scale.set":{
        var body=living(e);
        var key=ResourceLocation.fromNamespaceAndPath("${modId}","player_scale");
        double factor=num(a,"factor");
        // Keep distances in body lengths per tick consistent. Existing modifiers stay intact.
        for(var attribute:List.of(Attributes.SCALE,Attributes.MOVEMENT_SPEED,Attributes.STEP_HEIGHT,
            Attributes.BLOCK_INTERACTION_RANGE,Attributes.ENTITY_INTERACTION_RANGE,Attributes.JUMP_STRENGTH,
            Attributes.GRAVITY,Attributes.SAFE_FALL_DISTANCE)){
          var instance=body.getAttribute(attribute);
          if(instance==null)continue;
          instance.removeModifier(key);
          if(factor==1)continue;
          var modifier=new net.minecraft.world.entity.ai.attributes.AttributeModifier(key,factor-1,
            net.minecraft.world.entity.ai.attributes.AttributeModifier.Operation.ADD_MULTIPLIED_TOTAL);
          if(e instanceof ServerPlayer)instance.addTransientModifier(modifier);
          else instance.addPermanentModifier(modifier);
        }
        body.refreshDimensions();return null;
      }
      case "entity.findFreePosition":{
        var level=(ServerLevel)e.level();
        Vec3 target=vector(a.getAsJsonObject("target"));
        AABB range=new AABB(vector(a.getAsJsonObject("min")),vector(a.getAsJsonObject("max")));
        if(range.getXsize()>18||range.getYsize()>18||range.getZsize()>18)throw new IllegalArgumentException("Search range too large");
        double ratio=a.has("sizeRatio")?num(a,"sizeRatio"):1;
        var current=e.getBoundingBox().move(e.position().scale(-1));
        AABB body=new AABB(current.minX*ratio,current.minY*ratio,current.minZ*ratio,current.maxX*ratio,current.maxY*ratio,current.maxZ*ratio);
        java.util.function.Predicate<Vec3> fits=feet->{
          var box=body.move(feet).deflate(1e-7);
          return level.hasChunksAt(BlockPos.containing(box.minX,box.minY,box.minZ),BlockPos.containing(box.maxX,box.maxY,box.maxZ))
            && level.getWorldBorder().isWithinBounds(box) && !level.getBlockCollisions(e,box).iterator().hasNext();
        };
        if(range.inflate(1e-7).contains(target)&&fits.test(target))return point(target);
        // Vanilla searches for a box center. Script positions refer to the feet.
        Vec3 offset=body.getCenter();
        var allowed=net.minecraft.world.phys.shapes.Shapes.create(range.move(offset));
        return level.findFreePosition(e,allowed,target.add(offset),body.getXsize(),body.getYsize(),body.getZsize())
          .map(center->center.subtract(offset)).filter(fits).map(GameAccess::point).orElse(null);
      }
      case "entity.snapshot":return snapshot(e);
      case "entity.passengers":return e.getPassengers().stream().map(GameAccess::identity).toList();
      case "entity.target":return e instanceof Mob mob && mob.getTarget()!=null ? identity(mob.getTarget()) : null;
      case "entity.hostile":return e instanceof net.minecraft.world.entity.monster.Enemy;
      case "entity.vehicle":return e.getVehicle()==null?null:identity(e.getVehicle());
      case "entity.ride":return e.startRiding(require(server,str(a,"vehicle")));
      case "entity.dismount":e.stopRiding();return null;
      case "entity.baseMaxHealth":{
        LivingEntity living=living(e);
        var health=living.getAttribute(net.minecraft.world.entity.ai.attributes.Attributes.MAX_HEALTH);
        if(health==null)return false;
        health.setBaseValue(num(a,"value"));
        if(living.getHealth()>living.getMaxHealth())living.setHealth(living.getMaxHealth());
        return true;
      }
      case "entity.health":{LivingEntity living=living(e);living.setHealth((float)Math.min(num(a,"value"),living.getMaxHealth()));return null;}
      case "entity.velocity":e.setDeltaMovement(vector(a.getAsJsonObject("value")));e.hurtMarked=true;return null;
      case "entity.impulse":e.setDeltaMovement(e.getDeltaMovement().add(vector(a.getAsJsonObject("value"))));e.hurtMarked=true;return null;
      case "entity.teleport":{JsonObject location=a.getAsJsonObject("location");Vec3 pos=vector(location);
        JsonObject rotation=a.getAsJsonObject("rotation");
        boolean relative=rotation!=null && rotation.has("relativeYaw");
        float turn=relative?(float)num(rotation,"relativeYaw"):0;
        float yaw=rotation==null||relative?e.getYRot()+turn:(float)num(rotation,"yaw");
        float pitch=rotation==null||relative?e.getXRot():(float)num(rotation,"pitch");
        if(relative && rotation.has("relativePitch"))pitch=Math.clamp(pitch+(float)num(rotation,"relativePitch"),-90f,90f);
        var destination=level(server,str(location,"dimension"));
        ${fabricViews ? `if(relative && e instanceof ServerPlayer p && destination==p.serverLevel()){
          double angle=Math.toRadians(turn);
          var before=p.getDeltaMovement();
          // The connection subtracts the server angles. The client applies the delta to its latest look.
          p.connection.teleport(pos.x,pos.y,pos.z,yaw,pitch,Set.of(RelativeMovement.Y_ROT,RelativeMovement.X_ROT));
          p.setYHeadRot(yaw);
          p.setDeltaMovement(before.yRot((float)-angle));
          return null;
        }` : ""}
        e.teleportTo(destination,pos.x,pos.y,pos.z,Set.of(),yaw,pitch);return null;}
      case "entity.damage":{Entity source=str(a,"source")==null?null:require(server,str(a,"source"));var damage=e.damageSources();var cause=switch(str(a,"cause")){case "melee"->source instanceof LivingEntity living?damage.mobAttack(living):damage.generic();case "projectile"->source==null?damage.generic():damage.thrown(source,source);case "magic"->source==null?damage.magic():damage.indirectMagic(source,source);case "fire"->damage.onFire();case "fall"->damage.fall();case "explosion"->damage.explosion(source,source);default->source instanceof LivingEntity living?damage.mobAttack(living):damage.generic();};String custom=str(a,"damageType");if(custom!=null){var key=net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.DAMAGE_TYPE,ResourceLocation.parse(custom));var holder=server.registryAccess().registryOrThrow(net.minecraft.core.registries.Registries.DAMAGE_TYPE).getHolderOrThrow(key);cause=new net.minecraft.world.damagesource.DamageSource(holder,source);}return e.hurt(cause,(float)num(a,"amount"));}
      case "entity.addEffect","entity.removeEffect":{var effect=BuiltInRegistries.MOB_EFFECT.getHolder(ResourceLocation.parse(str(a,"typeId"))).orElseThrow();if(op.equals("entity.removeEffect"))living(e).removeEffect(effect);else living(e).addEffect(new MobEffectInstance(effect,integer(a,"duration",1),integer(a,"amplifier",0),false,bool(a,"showParticles",true)));return null;}
      case "entity.remove":if(e instanceof ServerPlayer)throw new IllegalArgumentException("Players cannot be removed");e.discard();return null;
      default:throw new IllegalArgumentException("Unknown game operation: "+op);
    }
  }
  private static Object playerOperation(ServerPlayer player,String op,JsonObject args){
    switch(op){
      case "player.selected.get":return player.getInventory().selected;
      case "player.selected.set":{
        int slot=integer(args,"value",0);
        if(slot<0||slot>8)throw new IllegalArgumentException("Invalid hotbar slot");
        player.getInventory().selected=slot;
        player.connection.send(new net.minecraft.network.protocol.game.ClientboundSetCarriedItemPacket(slot));
        return null;
      }
      case "player.mode.get":return player.gameMode.getGameModeForPlayer().getName();
      case "player.mode.set":player.setGameMode(net.minecraft.world.level.GameType.byName(str(args,"mode")));return null;
      case "player.scale.get":return player.getScale();
      case "player.movement":return Map.of("sneaking",player.isShiftKeyDown(),"sprinting",player.isSprinting(),"swimming",player.isSwimming(),"onGround",player.onGround(),
        "input",Map.of("forward",player.zza,"right",-player.xxa));
      case "player.experience":return Map.of("level",player.experienceLevel,"points",Math.round(player.experienceProgress*player.getXpNeededForNextLevel()),"nextLevelPoints",player.getXpNeededForNextLevel());
      case "player.experience.add":player.giveExperiencePoints(integer(args,"amount",0));return null;
      case "player.loot":{
        var key=net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.LOOT_TABLE,ResourceLocation.fromNamespaceAndPath("${modId}","rimeweave/"+str(args,"tableId")));
        var loot=player.server.reloadableRegistries().getLootTable(key);
        var context=new net.minecraft.world.level.storage.loot.LootParams.Builder(player.serverLevel())
          .withParameter(net.minecraft.world.level.storage.loot.parameters.LootContextParams.ORIGIN,player.position())
          .withParameter(net.minecraft.world.level.storage.loot.parameters.LootContextParams.THIS_ENTITY,player)
          .withLuck(player.getLuck()).create(net.minecraft.world.level.storage.loot.parameters.LootContextParamSets.CHEST);
        for(var gift:loot.getRandomItems(context))player.getInventory().placeItemBackInInventory(gift);
        return null;
      }
      case "player.levels.add":player.giveExperienceLevels(integer(args,"amount",0));return null;
      case "player.fog.set":{${fogs?'FogPackets.set(player,str(args,"layer"),str(args,"fogId"));return null;':'if(str(args,"fogId")!=null)throw new IllegalArgumentException("Unknown fog: "+str(args,"fogId"));return null;'}}
      case "player.animation.play":{${playerMotions?'PlayerMotionPackets.send(player,str(args,"name"));return null;':'throw new IllegalArgumentException("No player animations registered");'}}
      case "player.animation.stop":{${playerMotions?'PlayerMotionPackets.send(player,"");return null;':'return null;'}}
      ${choices ? 'case "player.choices.open":HudPackets.openChoices(player,args);return null;case "player.choices.preview":HudPackets.previewChoices(player,args);return null;case "player.choices.read":return HudPackets.readChoices(player);' : ""}
      ${rendering ? 'case "player.render":HudPackets.send(player,args.toString());return null;' : ""}
      case "player.actionBar":player.connection.send(new net.minecraft.network.protocol.game.ClientboundSetActionBarTextPacket(net.minecraft.network.chat.Component.literal(str(args,"text"))));return null;
      case "player.title":{
        player.connection.send(new net.minecraft.network.protocol.game.ClientboundSetTitlesAnimationPacket(integer(args,"fadeInTicks",10),integer(args,"stayTicks",70),integer(args,"fadeOutTicks",20)));
        player.connection.send(new net.minecraft.network.protocol.game.ClientboundSetSubtitleTextPacket(net.minecraft.network.chat.Component.literal(str(args,"subtitle"))));
        player.connection.send(new net.minecraft.network.protocol.game.ClientboundSetTitleTextPacket(net.minecraft.network.chat.Component.literal(str(args,"text"))));
        return null;
      }
      case "player.cooldown.reduce":{
        String category=str(args,"category");
        var entry=groups.getOrDefault(player,Map.of()).get(category);
        if(entry!=null && entry.end()>player.tickCount)
          cooldown(player,category,entry.items(),Math.max(0,entry.end()-player.tickCount-integer(args,"ticks",0)));
        return null;
      }
      case "player.equipment.damage","player.equipment.get","player.equipment.set","player.equipment.swap":{
        var slot=net.minecraft.world.entity.EquipmentSlot.byName(str(args,"slot"));
        ItemStack previous=player.getItemBySlot(slot);
        if(op.equals("player.equipment.damage")){
          if(!previous.isDamageableItem())return false;
          int damage=previous.getDamageValue()+integer(args,"amount",0);
          if(damage>=previous.getMaxDamage())previous.shrink(1);else previous.setDamageValue(damage);
          return true;
        }
        if(op.equals("player.equipment.get"))return stackInfo(previous);
        if(op.equals("player.equipment.set")){
          ItemStack replacement=args.get("stack").isJsonNull()?ItemStack.EMPTY:stack(args.getAsJsonObject("stack"));
          if(slot!=net.minecraft.world.entity.EquipmentSlot.MAINHAND&&slot!=net.minecraft.world.entity.EquipmentSlot.OFFHAND&&replacement.getCount()>1)return false;
          player.setItemSlot(slot,replacement);
          return true;
        }
        int index=integer(args,"index",0);
        if(index<0||index>=36)throw new IllegalArgumentException("Invalid inventory slot");
        var inventory=player.getInventory();
        if(slot==net.minecraft.world.entity.EquipmentSlot.MAINHAND&&inventory.selected==index)return true;
        ItemStack incoming=inventory.getItem(index);
        if(slot!=net.minecraft.world.entity.EquipmentSlot.MAINHAND&&slot!=net.minecraft.world.entity.EquipmentSlot.OFFHAND&&incoming.getCount()>1)return false;
        player.setItemSlot(slot,incoming);
        inventory.setItem(index,previous);
        inventory.setChanged();
        return true;
      }
      default:throw new IllegalArgumentException("Unknown player operation: "+op);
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
  private static BiFunction<Object,String[],Boolean> eventDispatch;
  private static final ThreadLocal<Integer> goalDepth=ThreadLocal.withInitial(()->0);
  public static boolean insideScriptGoal(){return goalDepth.get()>0;}
  public static boolean scriptGoal(Entity entity,String id,String phase){
    if(eventDispatch==null||!(entity.level() instanceof ServerLevel level))return false;
    int previous=goalDepth.get();goalDepth.set(previous+1);try{return eventDispatch.apply(level.getServer(),new String[]{"__goal",GSON.toJson(Map.of("id",entity.getStringUUID(),"goal",id,"phase",phase))});}finally{goalDepth.set(previous);}
  }
  public static void placed(net.minecraft.server.level.ServerPlayer player,net.minecraft.core.BlockPos pos){
    if(eventDispatch==null)return;
    ServerLevel level=player.serverLevel();
    var state=level.getBlockState(pos);
    var block=Map.of("typeId",net.minecraft.core.registries.BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString(),
        "dimensionId",GameAccess.dimension(level),"x",pos.getX(),"y",pos.getY(),"z",pos.getZ());
    send(eventDispatch,player,"block.place.after",Map.of("block",block,
        "player",Map.of("id",player.getStringUUID(),"name",player.getGameProfile().getName())));
  }
  private static boolean send(BiFunction<Object,String[],Boolean> dispatch,Entity entity,String event,Map<String,Object> data){if(!(entity.level() instanceof ServerLevel level))return false;return dispatch.apply(level.getServer(),new String[]{event,GSON.toJson(data)});}
  private static Map<String,Object> damage(Entity entity,DamageSource source,Float amount){Map<String,Object> data=new HashMap<>();data.put("entity",GameAccess.identity(entity));if(amount==null){data.put("tags",entity.getTags().stream().toList());data.put("position",GameAccess.point(entity.position()));data.put("dimensionId",GameAccess.dimension(entity.level()));}data.put("cause",source.getMsgId());if(source.getEntity()!=null)data.put("source",GameAccess.identity(source.getEntity()));if(amount!=null)data.put("amount",amount);return data;}
  public static void register(BiFunction<Object,String[],Boolean> dispatch){
    eventDispatch=dispatch;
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
