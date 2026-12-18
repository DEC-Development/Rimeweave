package net.fabricmc.fabric.api.event.lifecycle.v1;
import net.fabricmc.fabric.api.event.Event;
public final class ServerLifecycleEvents {
    public interface ServerStopped { void onServerStopped(Object server); }
    public static final Event<ServerStopped> SERVER_STOPPED = new Event<>();
}
