import dev.rimeweave.Runtime;
import java.util.*;
public class V8SpawnSmoke {
 public static void main(String[] args) throws Exception {
  List<String> out=new ArrayList<>();
  Runtime.Host host=new Runtime.Host(){public List<Runtime.Player> players(){return List.of();}public void sendMessage(String s){out.add(s);}public Map<String,String> spawnEntity(String t,Map<String,Object> p){if(!t.equals("minecraft:pig")||!p.get("dimension").equals("overworld"))throw new AssertionError(p);return Map.of("id","entity-1","typeId",t);}};
  try(Runtime runtime=new Runtime(host,"const e=__rimeweaveNative.world.spawnEntity('minecraft:pig',{x:1,y:2,z:3,dimension:'overworld'}); __rimeweaveNative.world.sendMessage(e.id+'|'+e.typeId);",0)){}
  if(!out.equals(List.of("entity-1|minecraft:pig")))throw new AssertionError(out);System.out.println("V8 ENTITY BRIDGE PASS");
 }
}
