import type { Config } from "../../project/types.mts";

/** Forge's runtime uses statically linked Minecraft calls, including production mappings. */
export function forgeRuntimeSource(c: Config, entities: boolean, particles: boolean, hud = false) {
  return `package dev.rimeweave;
import java.util.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import com.google.gson.*;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.*;
import net.minecraft.network.chat.Component;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.entity.*;
import net.minecraft.world.item.ItemStack;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.TickEvent;
import net.minecraftforge.event.server.ServerStoppingEvent;
import net.minecraftforge.event.server.ServerStoppedEvent;
import net.minecraftforge.event.entity.player.PlayerEvent;
import net.minecraftforge.event.entity.player.PlayerInteractEvent;
import net.minecraftforge.event.level.BlockEvent;
import rimeweave.mod_${c.id}.*;

public final class ForgeServerAdapter {
  private static final Gson JSON = new Gson();
  private final Map<MinecraftServer,Runtime> runtimes = new IdentityHashMap<>();
  private final Map<MinecraftServer,List<Runnable>> pendingBreaks = new IdentityHashMap<>();
  private final Set<MinecraftServer> stopping = Collections.newSetFromMap(new IdentityHashMap<>());
  private final String id;
  private ForgeServerAdapter(String id){this.id=id;}
  public static void register(String target,String id){new ForgeServerAdapter(id).listen();}
  private Runtime get(MinecraftServer server){
    return runtimes.computeIfAbsent(server,s->{
      try { return new Runtime(new Host(s));
      }catch(Exception e){throw new IllegalStateException("Cannot start "+id,e);}
    });
  }
  private void stop(MinecraftServer server){
    stopping.add(server);
    pendingBreaks.remove(server);
    var runtime=runtimes.remove(server);
    if(runtime!=null)try{runtime.close();}catch(Exception error){throw new IllegalStateException(error);}
  }
  private boolean event(ServerPlayer player,String name,Map<String,Object> fields){
    if(stopping.contains(player.server))return false;
    var runtime=name.equals("player.leave")?runtimes.get(player.server):get(player.server);
    return runtime!=null&&runtime.dispatch(name, snapshot(player, fields));
  }
  private String snapshot(ServerPlayer player,Map<String,Object> fields){
    Map<String,Object> data=new HashMap<>(fields);
    data.put("player",Map.of("id",player.getStringUUID(),"name",player.getGameProfile().getName()));
    return JSON.toJson(data);
  }
  private void listen(){
    var bus=MinecraftForge.EVENT_BUS;
    bus.addListener((TickEvent.ServerTickEvent.Post e)->{
      var server=e.getServer();
      if(stopping.contains(server))return;
      var checks=pendingBreaks.remove(server);
      if(checks!=null)checks.forEach(Runnable::run);
      get(server).tick();
    });
    // Dispose entity controllers while their native entities are still loaded.
    bus.addListener((ServerStoppingEvent e)->stop(e.getServer()));
    // Forge skips ServerStoppingEvent if the server loop throws.
    bus.addListener((ServerStoppedEvent e)->{
      var server=e.getServer();
      try{stop(server);}finally{stopping.remove(server);}
    });
    bus.addListener((PlayerEvent.PlayerLoggedInEvent e)->{if(e.getEntity() instanceof ServerPlayer p)event(p,"player.join",Map.of());});
    bus.addListener((PlayerEvent.PlayerLoggedOutEvent e)->{if(e.getEntity() instanceof ServerPlayer p)event(p,"player.leave",Map.of());});
    bus.addListener((BlockEvent.BreakEvent e)->{
      if(e.isCanceled() || !(e.getPlayer() instanceof ServerPlayer p) || stopping.contains(p.server))return;
      var runtime=get(p.server);
      if(!runtime.watches("block.break.before") && !runtime.watches("block.break.after"))return;
      var pos=e.getPos().immutable();
      var state=e.getState();
      String data=snapshot(p,Map.of("block",block(p,pos,state)));
      if(runtime.dispatch("block.break.before",data))e.setCanceled(true);
      else if(runtime.watches("block.break.after")){
        pendingBreaks.computeIfAbsent(p.server,key->new ArrayList<>()).add(()->{
          if(!e.isCanceled() && !e.getLevel().getBlockState(pos).is(state.getBlock()))
            runtime.dispatch("block.break.after",data);
        });
      }
    });
    bus.addListener((PlayerInteractEvent.RightClickBlock e)->{
      if(!e.isCanceled()&&e.getEntity() instanceof ServerPlayer p&&event(p,"block.interact.before",Map.of("block",block(p,e.getPos(),e.getLevel().getBlockState(e.getPos()))))){e.setCancellationResult(InteractionResult.FAIL);e.setCanceled(true);}
    });
    bus.addListener((PlayerInteractEvent.RightClickItem e)->{
      if(!e.isCanceled()&&e.getEntity() instanceof ServerPlayer p&&event(p,"item.use.before",Map.of("item",stack(e.getItemStack())))){e.setCancellationResult(InteractionResult.FAIL);e.setCanceled(true);}
    });
    GameEvents.register((server,event)->{Runtime runtime=runtimes.get(server);return runtime!=null&&runtime.dispatch(event[0],event[1]);});
  }
  private static Map<String,Object> block(ServerPlayer p,net.minecraft.core.BlockPos pos,net.minecraft.world.level.block.state.BlockState state){
    return Map.of("typeId",BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString(),"dimensionId",p.level().dimension().location().toString(),"x",pos.getX(),"y",pos.getY(),"z",pos.getZ());
  }
  private static Map<String,Object> stack(ItemStack value){
    Map<String,Object> result=new HashMap<>();result.put("typeId",BuiltInRegistries.ITEM.getKey(value.getItem()).toString());result.put("count",value.getCount());
    if(value.isDamageableItem())result.put("durability",Map.of("max",value.getMaxDamage(),"remaining",value.getMaxDamage()-value.getDamageValue()));return result;
  }
  private record Player(ServerPlayer value) implements Runtime.Player {
    public String id(){return value.getStringUUID();}
    public String name(){return value.getGameProfile().getName();}
    public void sendMessage(String message){value.sendSystemMessage(Component.literal(message));}
    public void runCommand(String command){value.server.getCommands().performPrefixedCommand(value.createCommandSourceStack(),command);}
  }
  private static Entity require(MinecraftServer server,String id){
    UUID uuid=UUID.fromString(id);for(ServerLevel level:server.getAllLevels()){Entity entity=level.getEntity(uuid);if(entity!=null)return entity;}
    throw new IllegalStateException("Entity no longer loaded: "+id);
  }
  private record Host(MinecraftServer server) implements Runtime.Host{
    public List<? extends Runtime.Player> players(){return server.getPlayerList().getPlayers().stream().filter(p->!p.isRemoved()).map(Player::new).toList();}
    public void sendMessage(String text){for(var player:players())player.sendMessage(text);}
    public String game(String op,String args){return GameAccess.invoke(server,op,args);}
    public boolean supportsEvent(String name){return Set.of("system.tick","player.join","player.leave","block.break.before","block.break.after","block.place.after","block.interact.before","item.use.before","entity.hurt.before","entity.hurt.after","entity.death","entity.load","entity.unload","entity.spawn").contains(name);}
    public Map<String,String> spawnEntity(String type,Map<String,Object> location){
      JsonObject args=new JsonObject();args.addProperty("dimension",String.valueOf(location.get("dimension")));args.addProperty("typeId",type);args.add("position",JSON.toJsonTree(location));
      var value=JsonParser.parseString(game("dimension.spawn",args.toString())).getAsJsonObject();return Map.of("id",value.get("id").getAsString(),"typeId",type);
    }
    public List<String> entityIds(String type){
      List<String> ids=new ArrayList<>();for(ServerLevel level:server.getAllLevels())for(Entity entity:level.getAllEntities())if(BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toString().equals(type))ids.add(entity.getStringUUID());return ids;
    }
    public String entityState(String id){try{Entity e=require(server,id);return (String)e.getClass().getMethod("rimeweaveState").invoke(e);}catch(NoSuchMethodException e){return null;}catch(ReflectiveOperationException e){throw new IllegalStateException(e);}}
    public void triggerEntityEvent(String id,String event){try{Entity e=require(server,id);e.getClass().getMethod("rimeweaveEvent",String.class).invoke(e,event);}catch(ReflectiveOperationException e){throw new IllegalStateException(e);}}
    public String held(String p,String hand){return ContentEvents.held(server,p,hand);}
    public int changeHeld(String p,String hand,int amount,boolean repair){return ContentEvents.changeHeld(server,p,hand,amount,repair);}
    public List<String> equipment(String slots){return ContentEvents.equipment(server,slots);}
    public List<String> contentEvents(){return ContentEvents.drain(server);}
    public void watchContentEvents(boolean enabled){ContentEvents.watch(server,enabled);}
    ${hud ? 'public void sendHud(String id,String frame){var player=server.getPlayerList().getPlayer(UUID.fromString(id));if(player!=null)HudPackets.send(player,frame);}' : ""}
    ${entities ? "public List<String> entityEvents(String type){return EntityEvents.drain(server,type);} public void watchEntityEvents(String type,boolean enabled){EntityEvents.watch(server,type,enabled);}" : ""}
    ${particles ? 'public void spawnParticle(String id,Map<String,Object> pos){ParticleEffects.spawn(server,id,String.valueOf(pos.get("dimension")),((Number)pos.get("x")).doubleValue(),((Number)pos.get("y")).doubleValue(),((Number)pos.get("z")).doubleValue(),String.valueOf(pos.get("variables")));}' : ""}
  }
}`;
}
