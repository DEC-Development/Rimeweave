package rimeweave.mod_mock_two;
import java.util.*;
public final class ContentEvents {
    private static final Map<Object,List<String>> queues=new IdentityHashMap<>();
    public static void watch(Object server,boolean enabled){if(enabled)queues.put(server,new ArrayList<>());else queues.remove(server);}
    public static List<String> drain(Object server){var queue=queues.get(server);var result=List.copyOf(queue);queue.clear();return result;}
    private static final Map<Object,Boolean> helmets=new IdentityHashMap<>();
    public static void setHelmet(Object server,boolean enabled){helmets.put(server,enabled);}
    public static List<String> equipment(Object server,String slots){
        if(!slots.equals("head"))throw new AssertionError("unexpected equipment slots: "+slots);
        String item=Boolean.TRUE.equals(helmets.get(server))?",\"item\":{\"typeId\":\"mock_two:helmet\",\"count\":1}":"";
        return List.of("{\"player\":{\"id\":\"p\",\"name\":\"Alex\"},\"slot\":\"head\""+item+"}");
    }
    private static final Map<Object,Integer> remaining=new IdentityHashMap<>();
    public static String held(Object server,String player,String hand){
        if(!hand.equals("mainhand"))return "";
        return "{\"typeId\":\"mock_two:pick\",\"count\":1,\"durability\":{\"max\":20,\"remaining\":"+remaining.getOrDefault(server,10)+"}}";
    }
    public static int changeHeld(Object server,String player,String hand,int amount,boolean repair){
        int before=remaining.getOrDefault(server,10);
        int after=repair?Math.min(20,before+amount):Math.max(0,before-amount);
        remaining.put(server,after);
        String data="{\"player\":{\"id\":\""+player+"\",\"name\":\"Alex\"},\"item\":"+held(server,player,hand)+",\"previousRemaining\":"+before+",\"remaining\":"+after+",\"maxDurability\":20,\"cause\":\""+(repair?"repair":"script")+"\"}";
        emit(server,"{\"kind\":\"item\",\"id\":\"mock_two:pick\",\"hook\":\"onDurabilityChange\",\"data\":"+data+"}");
        if(repair)emit(server,"{\"kind\":\"item\",\"id\":\"mock_two:pick\",\"hook\":\"onRepair\",\"data\":"+data+"}");
        return Math.abs(after-before);
    }
    public static void emit(Object server,String record){queues.get(server).add(record);}
}
