import com.caoccao.javet.interop.V8Host;
import com.caoccao.javet.interop.converters.JavetProxyConverter;
import java.util.List;

/** Experimental game-thread host; not wired into Fabric or NeoForge. */
public final class V8GameRuntime implements AutoCloseable {
  public interface Player {
    String id(); String name(); void sendMessage(String message); void runCommand(String command);
  }
  public interface Host {List<? extends Player> players(); void sendMessage(String message);}
  public static final class Bridge {
    private final Host host;
    public Bridge(Host host) { this.host=host; }
    public void sendMessage(String message) { host.sendMessage(message); }
    public int playerCount() { return host.players().size(); }
    public String playerId(int index) { return host.players().get(index).id(); }
    public String playerName(int index) { return host.players().get(index).name(); }
    private Player player(String id) { return host.players().stream().filter(p -> p.id().equals(id)).findFirst().orElseThrow(); }
    public void playerMessage(String id,String message) {player(id).sendMessage(message);}
    public void playerCommand(String id,String command) {player(id).runCommand(command);}
  }
  private final com.caoccao.javet.interop.V8Runtime runtime;
  private InspectorTcpBridge debugger;
  public V8GameRuntime(Host host, String source) throws Exception {this(host,source,0);}
  public V8GameRuntime(Host host, String source,int debugPort) throws Exception {
    runtime=V8Host.getV8Instance().createV8Runtime();
    try {
      runtime.setConverter(new JavetProxyConverter());
      runtime.getGlobalObject().set("__bridge",new Bridge(host));
      runtime.getExecutor("""
       (()=>{let now=0,nextId=1;const timers=new Map();
        globalThis.__rimeweaveNative={world:{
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
      runtime.getExecutor(source).setResourceName("rimeweave-bundle.js").executeVoid();
    } catch(Exception e) {if(debugger!=null)debugger.close();runtime.close();throw e;}
  }
  public void tick() throws Exception {runtime.getExecutor("__tick()").executeVoid();}
  public void close() throws Exception {try {if(debugger!=null)debugger.close();} finally {runtime.getGlobalObject().delete("__bridge");runtime.lowMemoryNotification();runtime.close();}}
}
