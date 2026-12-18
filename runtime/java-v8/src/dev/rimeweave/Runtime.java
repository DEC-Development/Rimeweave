package dev.rimeweave;
import com.caoccao.javet.interop.V8Host;
import com.caoccao.javet.interop.converters.JavetProxyConverter;
import com.caoccao.javet.enums.JSRuntimeType;
import com.caoccao.javet.interop.loader.IJavetLibLoadingListener;
import com.caoccao.javet.interop.loader.JavetLibLoader;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.List;
import java.util.Map;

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
    default Map<String,String> spawnEntity(String type,Map<String,Object> location) {throw new UnsupportedOperationException("Entity spawn unavailable");}
    default List<String> entityIds(String type) {throw new UnsupportedOperationException("Entity query unavailable");}
    default String entityState(String id) {throw new UnsupportedOperationException("Entity state unavailable");}
    default List<String> entityEvents(String id) {throw new UnsupportedOperationException("Entity events unavailable");}
    default void watchEntityEvents(String type,boolean enabled) {throw new UnsupportedOperationException("Entity events unavailable");}
    default void triggerEntityEvent(String id,String event) {throw new UnsupportedOperationException("Entity events unavailable");}
  }
  public static final class Bridge {
    private final Host host;
    public Bridge(Host host) { this.host=host; }
    public void sendMessage(String message) { host.sendMessage(message); }
    public String entityIds(String type) { return String.join("\n",host.entityIds(type)); }
    public String entityState(String id) { return host.entityState(id); }
    public String entityEvents(String id) { return String.join("\n",host.entityEvents(id)); }
    public void watchEntityEvents(String type,boolean enabled) { host.watchEntityEvents(type,enabled); }
    public void entityEvent(String id,String event) { host.triggerEntityEvent(id,event); }
    public String spawnEntity(String type,double x,double y,double z,String dimension) {
      String id=host.spawnEntity(type,Map.of("x",x,"y",y,"z",z,"dimension",dimension)).get("id");
      if(id==null)throw new IllegalStateException("Entity host returned no id");return id;
    }
    public int playerCount() { return host.players().size(); }
    public String playerId(int index) { return host.players().get(index).id(); }
    public String playerName(int index) { return host.players().get(index).name(); }
    private Player player(String id) { return host.players().stream().filter(p -> p.id().equals(id)).findFirst().orElseThrow(); }
    public void playerMessage(String id,String message) {player(id).sendMessage(message);}
    public void playerCommand(String id,String command) {player(id).runCommand(command);}
  }
  private final com.caoccao.javet.interop.V8Runtime runtime;
  private InspectorTcpBridge debugger;
  public Runtime(Host host, String source, String id) throws Exception {this(host,source,id.equals(System.getProperty("rimeweave.debug.modid"))?Integer.getInteger("rimeweave.debug.port",0):0);}
  public Runtime(Host host, String source,int debugPort) throws Exception {
    runtime=V8Host.getV8Instance().createV8Runtime();
    try {
      runtime.setConverter(new JavetProxyConverter());
      runtime.getGlobalObject().set("__bridge",new Bridge(host));
      runtime.getExecutor("""
       (()=>{let now=0,nextId=1;const timers=new Map();
        const split=value=>value?value.split('\\n'):[];
        function entity(id,typeId){return {id,typeId,
          get state(){return __bridge.entityState(id)??undefined;},
          triggerEvent(event){__bridge.entityEvent(id,event.includes(':')?event:typeId.split(':')[0]+':'+event);}
        };}
        globalThis.__rimeweaveNative={world:{
         spawnEntity:(type,pos)=>entity(__bridge.spawnEntity(type,pos.x,pos.y,pos.z,pos.dimension),type),
         getEntities:type=>split(__bridge.entityIds(type)).map(id=>entity(id,type)),
         __entityEvents:id=>split(__bridge.entityEvents(id)),
         __watchEntityEvents:(type,enabled)=>__bridge.watchEntityEvents(type,enabled),
         sendMessage: s=>__bridge.sendMessage(s),
         getPlayers:()=>{let a=[];for(let i=0;i<__bridge.playerCount();i++){
          let id=__bridge.playerId(i),name=__bridge.playerName(i);
          a.push({id,name,sendMessage:s=>__bridge.playerMessage(id,s),runCommand:s=>__bridge.playerCommand(id,s)});
         }return a;}
        },system:{runInterval:(f,n)=>{if(typeof f!=='function'||!Number.isInteger(n)||n<1)throw Error('Invalid interval');let id=nextId++;timers.set(id,{f,n,next:now+n});return id},clearRun:id=>timers.delete(id)}};
        globalThis.__tick=()=>{now++;for(const [id,t] of [...timers])if(timers.get(id)===t&&t.next<=now){t.next=now+t.n;t.f()}};
       })();
      """).setResourceName("rimeweave-host.js").executeVoid();
      if(debugPort>0) {debugger=new InspectorTcpBridge(runtime,debugPort);debugger.waitForDebugger();}
      runtime.getExecutor(source).setResourceName(System.getProperty("rimeweave.debug.source", "rimeweave-bundle.js")).executeVoid();
    } catch(Exception e) {if(debugger!=null)debugger.close();runtime.close();throw e;}
  }
  public void tick() {try {runtime.getExecutor("__tick()").executeVoid();} catch(Exception e) {throw new IllegalStateException(e);}}
  public void close() throws Exception {try {runtime.getExecutor("globalThis.__rimeweaveDispose?.()").executeVoid();} finally {try {if(debugger!=null)debugger.close();} finally {runtime.getGlobalObject().delete("__bridge");runtime.lowMemoryNotification();runtime.close();}}}
}
