package net.fabricmc.fabric.api.networking.v1;
import net.fabricmc.fabric.api.event.Event;
public final class ServerPlayConnectionEvents {
 public static class Handler { public final Object field_14140; public Handler(Object player){field_14140=player;} }
 public interface Join {void onJoin(Handler handler,Object sender,Object server);}
 public interface Disconnect {void onDisconnect(Handler handler,Object server);}
 public static final Event<Join> JOIN=new Event<>();
 public static final Event<Disconnect> DISCONNECT=new Event<>();
}
