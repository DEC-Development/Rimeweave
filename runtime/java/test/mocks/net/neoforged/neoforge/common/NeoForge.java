package net.neoforged.neoforge.common;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Consumer;
import net.neoforged.bus.api.IEventBus;
public class NeoForge {
    public static final Bus EVENT_BUS = new Bus();
    public static class Bus implements IEventBus {
        private final Map<Class<?>, Consumer<?>> listeners = new HashMap<>();
        public <T> void addListener(Class<T> type, Consumer<T> listener) { listeners.put(type, listener); }
        public <T> void post(T event) {
            @SuppressWarnings("unchecked")
            Consumer<T> callback = (Consumer<T>) listeners.get(event.getClass());
            callback.accept(event);
        }
    }
}
