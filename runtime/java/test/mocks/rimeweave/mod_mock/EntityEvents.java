package rimeweave.mod_mock;
import java.util.*;
/** Test fixture for the public methods of the generated native event bridge. */
public final class EntityEvents {
 private static final Map<Object,List<String>> events=new IdentityHashMap<>();
 public static void watch(Object server,String type,boolean enabled){if(enabled)events.computeIfAbsent(server,key->new ArrayList<>());else events.remove(server);}
 public static void emit(Object server,String entityId,String event){if(events.containsKey(server))events.get(server).add(entityId+"\t"+event);}
 public static List<String> drain(Object server,String type){List<String> queue=events.get(server);if(queue==null)return List.of();List<String> result=new ArrayList<>(queue);queue.clear();return result;}
}
