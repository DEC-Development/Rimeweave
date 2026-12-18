package dev.rimeweave;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
public class IsolationSmoke {
    public static void main(String[] args) throws Exception {
        for (String id : new String[] { "mock", "mock_two" }) {
            Object entry = Class.forName("rimeweave.mod_" + id + ".Entry").getConstructor().newInstance();
            entry.getClass().getMethod("onInitialize").invoke(entry);
        }
        if (ServerTickEvents.END_SERVER_TICK.listeners.size() != 2) throw new AssertionError("Missing listener");
        AdapterSmoke.Server server = new AdapterSmoke.Server();
        for (var listener : ServerTickEvents.END_SERVER_TICK.listeners) {
            listener.onEndTick(server);
            if (!server.manager.player.message.equals("Alex:1")) throw new AssertionError("Contexts shared");
        }
        for (var listener : ServerLifecycleEvents.SERVER_STOPPED.listeners) listener.onServerStopped(server);
        System.out.println("Two isolated Java runtimes passed");
    }
}
