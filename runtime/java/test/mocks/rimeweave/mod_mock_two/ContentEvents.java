package rimeweave.mod_mock_two;
import java.util.*;
public final class ContentEvents {
    private static final Map<Object,List<String>> queues=new IdentityHashMap<>();
    public static void watch(Object server,boolean enabled){if(enabled)queues.put(server,new ArrayList<>());else queues.remove(server);}
    public static List<String> drain(Object server){var queue=queues.get(server);var result=List.copyOf(queue);queue.clear();return result;}
    public static void emit(Object server,String record){queues.get(server).add(record);}
}
