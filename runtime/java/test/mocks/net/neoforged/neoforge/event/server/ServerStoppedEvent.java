package net.neoforged.neoforge.event.server;
public class ServerStoppedEvent {
    private final Object server;
    public ServerStoppedEvent(Object server) { this.server = server; }
    public Object getServer() { return server; }
}
