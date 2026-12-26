package dev.rimeweave;
import java.util.List;
import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;
import net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.minecraft.class_2561;
public class AdapterSmoke {
    public static class Profile {
        public String getName() { return "Alex"; }
        public java.util.UUID getId() { return java.util.UUID.fromString("00000000-0000-0000-0000-000000000002"); }
    }
    public static class Player {
        boolean removed;
        public boolean method_31481(){return removed;}
        public Server server;
        public boolean method_7325(){return false;}
        public ItemFixture method_5998(Object hand){return new ItemFixture();}
        public Server method_5682() {return server;}
        public String message = "";
        public String command = "";
        public Profile method_7334() { return new Profile(); }
        public void method_7353(class_2561 message, boolean overlay) { this.message = message.text; }
        public Player method_5671() { return this; }
    }
    public static class Manager {
        final Player player = new Player();
        public List<Player> method_14571() { return List.of(player); }
        public Player method_14602(java.util.UUID id) { return id.equals(player.method_7334().getId()) ? player : null; }
    }
    public static class Commands {
        public void method_44252(Player player, String command) { player.command = command; }
    }
    public static class Server {
        final Manager manager = new Manager();
        public Server(){manager.player.server=this;}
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
        var handler=new ServerPlayConnectionEvents.Handler(server.manager.player);
        ServerPlayConnectionEvents.JOIN.listener.onJoin(handler,null,server);
        if(!server.manager.player.command.equals("say joined 00000000-0000-0000-0000-000000000002"))throw new AssertionError("join event");
        var block=new BlockFixture();
        Object use=net.fabricmc.fabric.api.event.player.UseItemCallback.EVENT.listener.interact(server.manager.player,server.level,"main");
        if(!((net.minecraft.class_1271)use).canceled())throw new AssertionError("item use not canceled");
        if(net.fabricmc.fabric.api.event.player.UseBlockCallback.EVENT.listener.interact(server.manager.player,server.level,"main",block)!=net.minecraft.class_1269.field_5814)throw new AssertionError("block interaction not canceled");
        if(PlayerBlockBreakEvents.BEFORE.listener.beforeBlockBreak(server.level,server.manager.player,block,block,null))throw new AssertionError("break was not canceled");
        PlayerBlockBreakEvents.AFTER.listener.afterBlockBreak(server.level,server.manager.player,block,block,null);
        if(!server.manager.player.command.equals("say broken"))throw new AssertionError("after event");
        rimeweave.mod_mock.ContentEvents.emit(server,"""
            {"kind":"item","id":"mock:stew","hook":"onConsume","data":{"item":{"typeId":"mock:stew","count":1},"player":{"id":"p","name":"Alex"}}}
            """);
        rimeweave.mod_mock.ContentEvents.emit(server,"""
            {"kind":"block","id":"mock:frost","hook":"onPlace","data":{"block":{"typeId":"mock:frost","dimensionId":"minecraft:overworld","x":1,"y":2,"z":3},"previousTypeId":"minecraft:air"}}
            """);
        rimeweave.mod_mock.ContentEvents.emit(server,"""
            {"kind":"item","id":"mock:wand","hook":"onUse","data":{"item":{"typeId":"mock:wand","count":1},"player":{"id":"p","name":"Alex"}}}
            """);
        ServerTickEvents.END_SERVER_TICK.listener.onEndTick(server);
        if(!server.manager.player.command.equals("say wand used"))throw new AssertionError("content callback");

        if (!server.manager.player.message.equals("Alex:1")) throw new AssertionError(server.manager.player.message);
        rimeweave.mod_mock.ContentEvents.setHelmet(server,true);
        ServerTickEvents.END_SERVER_TICK.listener.onEndTick(server);
        if (!"00000000-0000-0000-0000-000000000001".equals(net.minecraft.class_1937.lastId)) throw new AssertionError("spawn missing");
        if (!server.manager.player.command.equals("say ok")) throw new AssertionError(server.manager.player.command);
        if (rimeweave.mod_mock.ParticleEffects.calls != 1) throw new AssertionError("particle bridge");
        rimeweave.mod_mock.ContentEvents.setHelmet(server,false);
        ServerTickEvents.END_SERVER_TICK.listener.onEndTick(server);
        if (!server.manager.player.message.equals("Alex:2")) throw new AssertionError("clearRun failed");
        if (!server.manager.player.command.equals("say entity event")) throw new AssertionError("event binding failed");
        server.manager.player.removed=true;
        ServerTickEvents.END_SERVER_TICK.listener.onEndTick(server);
        server.manager.player.removed=false;
        ServerTickEvents.END_SERVER_TICK.listener.onEndTick(server);
        if (!server.manager.player.message.equals("returned")) throw new AssertionError("respawn missing");
        ServerPlayConnectionEvents.DISCONNECT.listener.onDisconnect(handler,server);
        if(!server.manager.player.command.equals("say left 00000000-0000-0000-0000-000000000002"))throw new AssertionError("leave event");
        ServerLifecycleEvents.SERVER_STOPPED.listener.onServerStopped(server);
        System.out.println("Fabric adapter mock lifecycle and native calls passed");
    }
}
