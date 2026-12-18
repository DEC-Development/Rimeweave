package dev.rimeweave;
import com.caoccao.javet.interop.V8Host;
import com.caoccao.javet.interop.V8Runtime;
import com.caoccao.javet.exceptions.JavetException;
import com.caoccao.javet.interop.callback.IJavetDirectCallable;
import com.caoccao.javet.interop.callback.JavetCallbackContext;
import com.caoccao.javet.interop.callback.JavetCallbackType;
import com.caoccao.javet.interop.converters.JavetObjectConverter;
import com.caoccao.javet.values.V8Value;
import com.caoccao.javet.values.reference.V8ValueFunction;
import com.caoccao.javet.values.reference.V8ValueObject;
import com.caoccao.javet.enums.JSRuntimeType;
import com.caoccao.javet.interop.loader.IJavetLibLoadingListener;
import com.caoccao.javet.interop.loader.JavetLibLoader;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.List;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;

/** Game-thread V8 host for Java mods and script debugging. */
public final class Runtime implements AutoCloseable {
  static {
    // JVM native libraries belong to their defining classloader. Each mod has
    // its own engine classloader, so each must deploy a distinct library file.
    try {
      File directory=Files.createTempDirectory("rimeweave-v8-").toFile();
      JavetLibLoader.setLibLoadingListener(new IJavetLibLoadingListener() {
        @Override public File getLibPath(JSRuntimeType type) { return directory; }
      });
    } catch(IOException e) { throw new ExceptionInInitializerError(e); }
  }
  public interface Player {
    String id(); String name(); void sendMessage(String message); void runCommand(String command);
  }
  public interface Host {
    List<? extends Player> players(); void sendMessage(String message);
    default Player player(String id) {
      for (Player player : players()) if (player.id().equals(id)) return player;
      throw new IllegalStateException("Player no longer online: " + id);
    }
    default Map<String,String> spawnEntity(String type,Map<String,Object> location) {throw new UnsupportedOperationException("Entity spawn unavailable");}
    default boolean supportsEvent(String name) { return name.equals("system.tick"); }
    default String game(String operation,String args) {throw new UnsupportedOperationException("Game access unavailable: "+operation);}
    default void spawnParticle(String effect, Map<String,Object> location) { throw new UnsupportedOperationException("Particle spawning unavailable in this host"); }
        default List<String> entityIds(String type) {throw new UnsupportedOperationException("Entity query unavailable");}
    default String entityState(String id) {throw new UnsupportedOperationException("Entity state unavailable");}
    default List<String> entityEvents(String id) {throw new UnsupportedOperationException("Entity events unavailable");}
    default void watchEntityEvents(String type,boolean enabled) {throw new UnsupportedOperationException("Entity events unavailable");}
    default String held(String player,String hand) {throw new UnsupportedOperationException("Held item unavailable");}
        default int changeHeld(String player,String hand,int amount,boolean repair) {throw new UnsupportedOperationException("Held item durability unavailable");}
        default void sendHud(String player,String frame){throw new UnsupportedOperationException("HUD unavailable");}
        default List<String> equipment(String slots) {throw new UnsupportedOperationException("Equipment snapshots unavailable");}
        default List<String> contentEvents() {throw new UnsupportedOperationException("Content events unavailable");}
        default void watchContentEvents(boolean enabled) {throw new UnsupportedOperationException("Content events unavailable");}
        default void triggerEntityEvent(String id,String event) {throw new UnsupportedOperationException("Entity events unavailable");}
  }
  private final V8Runtime runtime;
  private V8ValueFunction tickFunction;
  private V8ValueFunction dispatchFunction;
  private InspectorTcpBridge debugger;
  private final Set<String> watchedEvents = new HashSet<>();
  public Runtime(Host host, String source, String id) throws Exception {this(host,source,id.equals(System.getProperty("rimeweave.debug.modid"))?Integer.getInteger("rimeweave.debug.port",0):0);}
  public Runtime(Host host, String source,int debugPort) throws Exception {
    runtime=V8Host.getV8Instance().createV8Runtime();
    try {
      runtime.setConverter(new JavetObjectConverter());
      bindBridge(host);
      runtime.getExecutor("""
       (()=>{let now=0,nextId=1;const timers=new Map();
        function entity(id,typeId){return {id,typeId,
          get state(){return __bridge.entityState(id)??undefined;},
          triggerEvent(event){__bridge.entityEvent(id,event.includes(':')?event:typeId.split(':')[0]+':'+event);}
        };}
        globalThis.__rimeweaveNative={events:{supports:name=>__bridge.supportsEvent(name),watch:(name,enabled)=>__bridge.watchEvent(name,enabled)},world:{
         __game:(operation,args)=>__bridge.game(operation,args),
         __entityHandle:(id,type,name)=>Object.assign(entity(id,type),name===undefined?{}:{name,sendMessage:s=>__bridge.playerMessage(id,s),runCommand:s=>__bridge.playerCommand(id,s)}),
         spawnParticle:(effect,pos,variables)=>__bridge.spawnParticle(effect,pos.x,pos.y,pos.z,pos.dimension,JSON.stringify(variables)),
         spawnEntity:(type,pos)=>entity(__bridge.spawnEntity(type,pos.x,pos.y,pos.z,pos.dimension),type),
         getEntities:type=>__bridge.entityIds(type).map(id=>entity(id,type)),
         __held:(player,hand)=>__bridge.held(player,hand),
         __changeHeld:(player,hand,amount,repair)=>__bridge.changeHeld(player,hand,amount,repair),
         __hud:(player,frame)=>__bridge.sendHud(player,frame),
         __equipment:slots=>__bridge.equipment(slots),
         __contentEvents:()=>__bridge.contentEvents(),
         __watchContentEvents:enabled=>__bridge.watchContentEvents(enabled),
         __entityEvents:id=>__bridge.entityEvents(id),
         __watchEntityEvents:(type,enabled)=>__bridge.watchEntityEvents(type,enabled),
         sendMessage: s=>__bridge.sendMessage(s),
         getPlayers:()=>{const snapshots=__bridge.players(), a=[];for(let i=0;i<snapshots.length;i+=2){
          const id=snapshots[i],name=snapshots[i+1];
          a.push({id,name,sendMessage:s=>__bridge.playerMessage(id,s),runCommand:s=>__bridge.playerCommand(id,s)});
         }return a;}
        },system:{runInterval:(f,n)=>{if(typeof f!=='function'||!Number.isInteger(n)||n<1)throw Error('Invalid interval');let id=nextId++;timers.set(id,{f,n,next:now+n});return id},clearRun:id=>timers.delete(id)}};
        globalThis.__tick=dispatchTick=>{if(dispatchTick)globalThis.__rimeweaveDispatch('system.tick','');now++;for(const [id,t] of [...timers])if(timers.get(id)===t&&t.next<=now){t.next=now+t.n;t.f()}};
       })();
      """).setResourceName("rimeweave-host.js").executeVoid();
      if(debugPort>0) {debugger=new InspectorTcpBridge(runtime,debugPort);debugger.waitForDebugger();}
      runtime.getExecutor(source).setResourceName(System.getProperty("rimeweave.debug.source", "rimeweave-bundle.js")).executeVoid();
      tickFunction=runtime.getGlobalObject().get("__tick");
      V8Value dispatcher=runtime.getGlobalObject().get("__rimeweaveDispatch");
      if(dispatcher instanceof V8ValueFunction function) dispatchFunction=function;
      else dispatcher.close();
    } catch(Exception e) {try { release(); } catch(Exception close) { e.addSuppressed(close); } throw e;}
  }
  private static void bindVoid(V8ValueObject object, String name, IJavetDirectCallable.NoThisAndNoResult<JavetException> callback) throws JavetException {
    if (!object.bindFunction(new JavetCallbackContext(name,JavetCallbackType.DirectCallNoThisAndNoResult,callback)))
      throw new IllegalStateException("Could not bind " + name);
  }
  private static void bindValue(V8ValueObject object, String name, IJavetDirectCallable.NoThisAndResult<JavetException> callback) throws JavetException {
    if (!object.bindFunction(new JavetCallbackContext(name,JavetCallbackType.DirectCallNoThisAndResult,callback)))
      throw new IllegalStateException("Could not bind " + name);
  }
  private void bindBridge(Host host) throws JavetException {
    // Plain native functions bypass dynamic Java proxies and their reflection / property traps.
    try (V8ValueObject bridge=runtime.createV8ValueObject()) {
      bindValue(bridge,"supportsEvent", args -> runtime.createV8ValueBoolean(host.supportsEvent(args[0].asString())));
      bindValue(bridge,"game",args->runtime.createV8ValueString(host.game(args[0].asString(),args[1].asString())));
      bindVoid(bridge,"watchEvent", args -> {
        String name=args[0].asString();
        if(args[1].asBoolean()) watchedEvents.add(name); else watchedEvents.remove(name);
      });
      bindVoid(bridge,"sendMessage",args->host.sendMessage(args[0].asString()));
      bindVoid(bridge,"spawnParticle",args->host.spawnParticle(args[0].asString(),Map.of(
        "x",args[1].asDouble(),"y",args[2].asDouble(),"z",args[3].asDouble(),"dimension",args[4].asString(),"variables",args[5].asString())));
      bindValue(bridge,"spawnEntity",args->{
        String id=host.spawnEntity(args[0].asString(),Map.of("x",args[1].asDouble(),"y",args[2].asDouble(),"z",args[3].asDouble(),"dimension",args[4].asString())).get("id");
        if(id==null)throw new IllegalStateException("Entity host returned no id");
        return runtime.createV8ValueString(id);
      });
      bindValue(bridge,"entityIds",args->runtime.toV8Value(host.entityIds(args[0].asString())));
      bindValue(bridge,"entityState",args->{
        String state=host.entityState(args[0].asString());
        return state==null?runtime.createV8ValueNull():runtime.createV8ValueString(state);
      });
      bindValue(bridge,"held",args->runtime.createV8ValueString(host.held(args[0].asString(),args[1].asString())));
      bindValue(bridge,"changeHeld",args->runtime.createV8ValueInteger(host.changeHeld(args[0].asString(),args[1].asString(),args[2].asInt(),args[3].asBoolean())));
      bindVoid(bridge,"sendHud",args->host.sendHud(args[0].asString(),args[1].asString()));
      bindValue(bridge,"equipment",args->runtime.toV8Value(host.equipment(args[0].asString())));
      bindValue(bridge,"contentEvents",args->runtime.toV8Value(host.contentEvents()));
      bindVoid(bridge,"watchContentEvents",args->host.watchContentEvents(args[0].asBoolean()));
      bindValue(bridge,"entityEvents",args->runtime.toV8Value(host.entityEvents(args[0].asString())));
      bindVoid(bridge,"watchEntityEvents",args->host.watchEntityEvents(args[0].asString(),args[1].asBoolean()));
      bindVoid(bridge,"entityEvent",args->host.triggerEntityEvent(args[0].asString(),args[1].asString()));
      bindValue(bridge,"players",args->{
        List<? extends Player> players=host.players();
        String[] snapshots=new String[players.size()*2];
        int index=0;
        for(Player player: players) { snapshots[index++]=player.id(); snapshots[index++]=player.name(); }
        return runtime.toV8Value(snapshots);
      });
      bindVoid(bridge,"playerMessage",args->host.player(args[0].asString()).sendMessage(args[1].asString()));
      bindVoid(bridge,"playerCommand",args->host.player(args[0].asString()).runCommand(args[1].asString()));
      runtime.getGlobalObject().set("__bridge",bridge);
    }
  }
  public boolean watches(String name) { return watchedEvents.contains(name); }
    public boolean dispatch(String name,String payload) {
    if (!watchedEvents.contains(name)) return false;
    try {
      if(dispatchFunction==null) throw new IllegalStateException("Event dispatcher missing");
      return Boolean.TRUE.equals(dispatchFunction.callBoolean(null,name,payload));
    }
    catch(Exception e) {throw new IllegalStateException(e);}
  }
  public void tick() {try {tickFunction.callVoid(null,watchedEvents.contains("system.tick"));} catch(Exception e) {throw new IllegalStateException(e);}}
  private void release() throws Exception {
    try {if(debugger!=null)debugger.close();}
    finally {
      try {if(tickFunction!=null)tickFunction.close();}
      finally {try {if(dispatchFunction!=null)dispatchFunction.close();}
        finally {try {runtime.getGlobalObject().delete("__bridge");runtime.lowMemoryNotification();} finally {runtime.close();}}
      }
    }
  }
  public void close() throws Exception {try {runtime.getExecutor("globalThis.__rimeweaveDispose?.()").executeVoid();} finally {release();}}
}
