package net.fabricmc.fabric.api.event.lifecycle.v1;
import net.fabricmc.fabric.api.event.Event;
public final class ServerTickEvents {
    public interface EndTick { void onEndTick(Object server); }
    public static final Event<EndTick> END_SERVER_TICK = new Event<>();
}
