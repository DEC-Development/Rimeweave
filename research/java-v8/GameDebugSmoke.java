import java.util.*;
public class GameDebugSmoke {
 public static void main(String[] args) throws Exception {
  List<String> output=new ArrayList<>();
  V8GameRuntime.Player player=new V8GameRuntime.Player(){public String id(){return "id";}public String name(){return "Alex";}public void sendMessage(String s){output.add(s);}public void runCommand(String s){output.add(s);}};
  V8GameRuntime.Host host=new V8GameRuntime.Host(){public List<? extends V8GameRuntime.Player> players(){return List.of(player);}public void sendMessage(String s){output.add(s);}};
  String script="let count = 0;\n__rimeweaveNative.system.runInterval(() => {\n  count++;\n  __rimeweaveNative.world.getPlayers()[0].sendMessage('Hi ' + count);\n}, 1);";
  try(V8GameRuntime v8=new V8GameRuntime(host,script,Integer.parseInt(args[0]))){v8.tick();v8.tick();}
  if(!output.equals(List.of("Hi 1","Hi 2")))throw new AssertionError(output);
  System.out.println("V8 GAME HOST DEBUG PASS");
 }
}
