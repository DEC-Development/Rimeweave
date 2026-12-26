package dev.rimeweave;
import java.util.List;
import net.neoforged.neoforge.event.entity.player.PlayerEvent;
import net.neoforged.neoforge.event.level.BlockEvent;
import net.minecraft.network.chat.Component;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.tick.ServerTickEvent;
import net.neoforged.neoforge.event.server.ServerStoppedEvent;
public class NeoSmoke {
    public static class Trellis extends BlockFixture {
        @Override public String getBlock() { return "mock:trellis"; }
    }
    public static class Profile {
        public String getName() { return "Alex"; }
        public java.util.UUID getId() { return java.util.UUID.fromString("00000000-0000-0000-0000-000000000002"); }
    }
    public static class Player {
        boolean removed;
        public boolean isRemoved(){return removed;}
        public Server server;
        public boolean isSpectator(){return false;}
        public Server getServer() {return server;}
        public String message = "";
        public String command = "";
        public int removals;
        public Profile getGameProfile() { return new Profile(); }
        public void sendSystemMessage(Component text) { message = text.text; }
        public Player createCommandSourceStack() { return this; }
    }
    public static class Manager {
        final Player player = new Player();
        public List<Player> getPlayers() { return List.of(player); }
        public Player getPlayer(java.util.UUID id) { return id.equals(player.getGameProfile().getId()) ? player : null; }
    }
    public static class Commands {
        public void performPrefixedCommand(Player player, String command) { player.command = command; if(command.equals("say trellis removed"))player.removals++; }
    }
    public static class Server {
        final Manager manager = new Manager();
        public Server(){manager.player.server=this;}
        final net.minecraft.world.level.Level level = new net.minecraft.world.level.Level(this);
        public net.minecraft.world.level.Level getLevel(net.minecraft.resources.ResourceKey key) { return level; }
        public Iterable<net.minecraft.world.level.Level> getAllLevels() {return List.of(level);}
        public Manager getPlayerList() { return manager; }
        public Commands getCommands() { return new Commands(); }
    }
    public static void main(String[] args) throws Exception {
        // NeoForge supplies the mod bus to entries declaring an IEventBus parameter.
        var entry = Class.forName("rimeweave.mod_mock.Entry");
        var constructors = entry.getConstructors();
        if (constructors.length != 1) throw new AssertionError("Expected a single mod constructor");
        if (constructors[0].getParameterCount() == 0) constructors[0].newInstance();
        else entry.getConstructor(net.neoforged.bus.api.IEventBus.class).newInstance(new NeoForge.Bus());
        Server server = new Server();
        NeoForge.EVENT_BUS.post(new PlayerEvent.PlayerLoggedInEvent(server.manager.player));
        if(!server.manager.player.command.equals("say joined 00000000-0000-0000-0000-000000000002"))throw new AssertionError("join event");
        var block=new BlockFixture();
        var itemUse=new net.neoforged.neoforge.event.entity.player.PlayerInteractEvent.RightClickItem(server.manager.player,server.level,new ItemFixture());
        NeoForge.EVENT_BUS.post(itemUse);
        if(!itemUse.isCanceled()||itemUse.result!=net.minecraft.world.InteractionResult.FAIL)throw new AssertionError("item use not canceled");
        var interact=new net.neoforged.neoforge.event.entity.player.PlayerInteractEvent.RightClickBlock(server.manager.player,server.level,block);
        NeoForge.EVENT_BUS.post(interact);
        if(!interact.isCanceled()||interact.result!=net.minecraft.world.InteractionResult.FAIL)throw new AssertionError("block interaction not canceled");
        var breaking=new BlockEvent.BreakEvent(server.manager.player,server.level,block,block);
        NeoForge.EVENT_BUS.post(breaking);
        if(!breaking.isCanceled())throw new AssertionError("break was not canceled");
        rimeweave.mod_mock.ContentEvents.emit(server,"""
            {"kind":"item","id":"mock:stew","hook":"onConsume","data":{"item":{"typeId":"mock:stew","count":1},"player":{"id":"p","name":"Alex"}}}
            """);
        rimeweave.mod_mock.ContentEvents.emit(server,"""
            {"kind":"block","id":"mock:frost","hook":"onPlace","data":{"block":{"typeId":"mock:frost","dimensionId":"minecraft:overworld","x":1,"y":2,"z":3},"previousTypeId":"minecraft:air"}}
            """);
        rimeweave.mod_mock.ContentEvents.emit(server,"""
            {"kind":"item","id":"mock:wand","hook":"onUse","data":{"item":{"typeId":"mock:wand","count":1},"player":{"id":"p","name":"Alex"}}}
            """);
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        if(!server.manager.player.command.equals("say wand used"))throw new AssertionError("content callback");

        if (!server.manager.player.message.equals("Alex:1")) throw new AssertionError(server.manager.player.message);
        rimeweave.mod_mock.ContentEvents.setHelmet(server,true);
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        if (!"00000000-0000-0000-0000-000000000001".equals(net.minecraft.world.level.Level.lastId)) throw new AssertionError("spawn missing");
        if (!server.manager.player.command.equals("say ok")) throw new AssertionError(server.manager.player.command);
        if (rimeweave.mod_mock.ParticleEffects.calls != 1) throw new AssertionError("particle bridge");
        rimeweave.mod_mock.ContentEvents.setHelmet(server,false);
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        if (!server.manager.player.message.equals("Alex:2")) throw new AssertionError("clearRun failed");
        if (!server.manager.player.command.equals("say entity event")) throw new AssertionError("event binding failed");
        server.manager.player.removed=true;
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        server.manager.player.removed=false;
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        if (!server.manager.player.message.equals("returned")) throw new AssertionError("respawn missing");
        var trellis = new Trellis();
        var unchanged = new BlockEvent.BreakEvent(server.manager.player,server.level,trellis,trellis);
        NeoForge.EVENT_BUS.post(unchanged);
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        var canceled = new BlockEvent.BreakEvent(server.manager.player,server.level,trellis,trellis);
        NeoForge.EVENT_BUS.post(canceled);
        canceled.setCanceled(true);
        server.level.replacement = block;
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        server.level.replacement = null;
        var success = new BlockEvent.BreakEvent(server.manager.player,server.level,trellis,trellis);
        NeoForge.EVENT_BUS.post(success);
        if(success.isCanceled() || server.manager.player.removals != 0)throw new AssertionError("premature afterBreak");
        server.level.replacement = block;
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        NeoForge.EVENT_BUS.post(new ServerTickEvent.Post(server));
        if(server.manager.player.removals != 1)throw new AssertionError("afterBreak must fire exactly once");
        NeoForge.EVENT_BUS.post(new PlayerEvent.PlayerLoggedOutEvent(server.manager.player));
        if(!server.manager.player.command.equals("say left 00000000-0000-0000-0000-000000000002"))throw new AssertionError("leave event");
        NeoForge.EVENT_BUS.post(new ServerStoppedEvent(server));
        System.out.println("NeoForge adapter mock lifecycle and native calls passed");
    }
}
