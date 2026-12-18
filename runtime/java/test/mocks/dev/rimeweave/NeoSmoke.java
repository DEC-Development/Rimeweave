package dev.rimeweave;
import java.util.List;
import net.minecraft.network.chat.Component;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.tick.ServerTickEvent;
import net.neoforged.neoforge.event.server.ServerStoppedEvent;
public class NeoSmoke {
    public static class Profile {
        public String getName() { return "Alex"; }
        public String getId() { return "abc"; }
    }
    public static class Player {
        public String message = "";
        public String command = "";
        public Profile getGameProfile() { return new Profile(); }
        public void sendSystemMessage(Component text) { message = text.text; }
        public Player createCommandSourceStack() { return this; }
    }
    public static class Manager {
        final Player player = new Player();
        public List<Player> getPlayers() { return List.of(player); }
    }
    public static class Commands {
        public void performPrefixedCommand(Player player, String command) { player.command = command; }
    }
    public static class Server {
        final Manager manager = new Manager();
        final net.minecraft.world.level.Level level = new net.minecraft.world.level.Level(this);
        public net.minecraft.world.level.Level getLevel(net.minecraft.resources.ResourceKey key) { return level; }
        public Iterable<net.minecraft.world.level.Level> getAllLevels() {return List.of(level);}
        public Manager getPlayerList() { return manager; }
        public Commands getCommands() { return new Commands(); }
    }
    public static void main(String[] args) throws Exception {
        Class.forName("rimeweave.mod_mock.Entry").getConstructor().newInstance();
        Server server = new Server();
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        if (!server.manager.player.message.equals("Alex:1")) throw new AssertionError(server.manager.player.message);
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        if (!"00000000-0000-0000-0000-000000000001".equals(net.minecraft.world.level.Level.lastId)) throw new AssertionError("spawn missing");
        if (!server.manager.player.command.equals("say ok")) throw new AssertionError(server.manager.player.command);
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        if (!server.manager.player.message.equals("Alex:2")) throw new AssertionError("clearRun failed");
        if (!server.manager.player.command.equals("say entity event")) throw new AssertionError("event binding failed");
        NeoForge.EVENT_BUS.post(new ServerStoppedEvent(server));
        System.out.println("NeoForge adapter mock lifecycle and native calls passed");
    }
}
