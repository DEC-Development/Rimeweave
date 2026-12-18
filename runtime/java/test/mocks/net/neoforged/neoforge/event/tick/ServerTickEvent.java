package net.neoforged.neoforge.event.tick;
public class ServerTickEvent {
    public static class Post {
        private final Object server;
        public Post(Object server) { this.server = server; }
        public Object getServer() { return server; }
    }
}
