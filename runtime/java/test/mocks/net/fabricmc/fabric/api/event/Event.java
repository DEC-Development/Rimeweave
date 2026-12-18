package net.fabricmc.fabric.api.event;
public class Event<T> {
    public T listener;
    public final java.util.List<T> listeners = new java.util.ArrayList<>();
    public void register(T listener) { this.listener = listener; listeners.add(listener); }
}
