package dev.rimeweave;
import java.util.List;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.minecraft.class_2561;
public class AdapterSmoke {
    public static class Profile {
        public String getName() { return "Alex"; }
        public String getId() { return "abc"; }
    }
    public static class Player {
        public String message = "";
        public String command = "";
        public Profile method_7334() { return new Profile(); }
        public void method_7353(class_2561 message, boolean overlay) { this.message = message.text; }
        public Player method_5671() { return this; }
    }
    public static class Manager {
        final Player player = new Player();
        public List<Player> method_14571() { return List.of(player); }
    }
    public static class Commands {
        public void method_44252(Player player, String command) { player.command = command; }
    }
    public static class Server {
        final Manager manager = new Manager();
        final net.minecraft.class_1937 level = new net.minecraft.class_1937(this);
        public net.minecraft.class_1937 method_3847(net.minecraft.class_5321 key) { return level; }
        public Iterable<net.minecraft.class_1937> method_3738() {return List.of(level);}
        public Manager method_3760() { return manager; }
        public Commands method_3734() { return new Commands(); }
    }
    public static void main(String[] args) throws Exception {
        Object entry = Class.forName("rimeweave.mod_mock.Entry").getConstructor().newInstance();
        entry.getClass().getMethod("onInitialize").invoke(entry);
        Server server = new Server();
        ServerTickEvents.END_SERVER_TICK.listener.onEndTick(server);
        if (!server.manager.player.message.equals("Alex:1")) throw new AssertionError(server.manager.player.message);
        ServerTickEvents.END_SERVER_TICK.listener.onEndTick(server);
        if (!"00000000-0000-0000-0000-000000000001".equals(net.minecraft.class_1937.lastId)) throw new AssertionError("spawn missing");
        if (!server.manager.player.command.equals("say ok")) throw new AssertionError(server.manager.player.command);
        ServerTickEvents.END_SERVER_TICK.listener.onEndTick(server);
        if (!server.manager.player.message.equals("Alex:2")) throw new AssertionError("clearRun failed");
        if (!server.manager.player.command.equals("say entity event")) throw new AssertionError("event binding failed");
        ServerLifecycleEvents.SERVER_STOPPED.listener.onServerStopped(server);
        System.out.println("Fabric adapter mock lifecycle and native calls passed");
    }
}
