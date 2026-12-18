import java.util.*;
public class HostSmoke {
 public static void main(String[] args) throws Exception {
  List<String> output=new ArrayList<>();
  V8GameRuntime.Player player=new V8GameRuntime.Player(){ public String id(){return "id1";}public String name(){return "Alex";}public void sendMessage(String m){output.add(m);}public void runCommand(String c){output.add(c);} };
  V8GameRuntime.Host host=new V8GameRuntime.Host(){public List<? extends V8GameRuntime.Player> players(){return List.of(player);}public void sendMessage(String s){output.add(s);}};
  try(V8GameRuntime engine=new V8GameRuntime(host,"let n=0; let h=__rimeweaveNative.system.runInterval(()=>{n++; for(const p of __rimeweaveNative.world.getPlayers()){p.sendMessage(p.name+':'+n); if(n===2){p.runCommand('say hello');__rimeweaveNative.system.clearRun(h)}}},1);")) {
   engine.tick();engine.tick();engine.tick();
  }
  if(!output.equals(List.of("Alex:1","Alex:2","say hello"))) throw new AssertionError(output);
  System.out.println("V8 game host mock PASS");
 }
}
