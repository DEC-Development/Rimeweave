package dev.rimeweave;

import java.io.InputStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.lang.reflect.Proxy;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/** Loader integration uses the public event APIs and Fabric's mapping resolver. */
public final class ServerAdapter {
    private final String target;
    private final String id;
    private final Object resolver;
    private final Map<Object, Runtime> servers = new IdentityHashMap<>();

    private ServerAdapter(String target, String id) throws Exception {
        this.target = target;
        this.id = id;
        if (target.equals("fabric")) {
            Object loader = Class.forName("net.fabricmc.loader.api.FabricLoader")
                .getMethod("getInstance").invoke(null);
            resolver = Class.forName("net.fabricmc.loader.api.FabricLoader")
                .getMethod("getMappingResolver").invoke(loader);
        } else if (target.equals("neoforge")) resolver = null;
        else throw new IllegalArgumentException("Unknown target " + target);
    }

    public static void register(String target, String id) {
        try {
            ServerAdapter adapter = new ServerAdapter(target, id);
            if (target.equals("fabric")) {
                adapter.fabric("net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents",
                    "END_SERVER_TICK", server -> adapter.onTick(server));
                adapter.fabric("net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents",
                    "SERVER_STOPPED", server -> adapter.stop(server));
            } else {
                Class<?> neo = Class.forName("net.neoforged.neoforge.common.NeoForge");
                Object bus = neo.getField("EVENT_BUS").get(null);
                Class<?> busType = Class.forName("net.neoforged.bus.api.IEventBus");
                Method add = busType.getMethod("addListener", Class.class, Consumer.class);
                Class<?> tick = Class.forName("net.neoforged.neoforge.event.tick.ServerTickEvent$Post");
                add.invoke(bus, tick, (Consumer<Object>) event ->
                    adapter.onTick(call(event, "getServer")));
                Class<?> stopped = Class.forName("net.neoforged.neoforge.event.server.ServerStoppedEvent");
                add.invoke(bus, stopped, (Consumer<Object>) event ->
                    adapter.stop(call(event, "getServer")));
            }
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("Failed to register Rimeweave " + target + " adapter", e);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to initialize Rimeweave " + target + " adapter", e);
        }
    }

    private void stop(Object server) {
        Runtime runtime = servers.remove(server);
        if (runtime != null) {
            try { runtime.close(); } catch (Exception e) { throw new IllegalStateException(e); }
        }
    }

    private void fabric(String owner, String name, Consumer<Object> action) throws Exception {
        Object event = Class.forName(owner).getField(name).get(null);
        Method register = Class.forName("net.fabricmc.fabric.api.event.Event")
            .getMethod("register", Object.class);
        Class<?> listener = Class.forName(owner + "$" + switch (name) {
            case "END_SERVER_TICK" -> "EndTick";
            case "SERVER_STOPPED" -> "ServerStopped";
            default -> throw new IllegalArgumentException(name);
        });
        Object proxy = Proxy.newProxyInstance(listener.getClassLoader(), new Class<?>[] { listener },
            (obj, method, args) -> {
                if (method.getDeclaringClass() == Object.class) return switch (method.getName()) {
                    case "toString" -> "Rimeweave " + id;
                    case "hashCode" -> System.identityHashCode(obj);
                    case "equals" -> obj == args[0];
                    default -> null;
                };
                action.accept(args[0]);
                return null;
            });
        register.invoke(event, proxy);
    }

    private void onTick(Object server) {
        Runtime runtime = servers.get(server);
        if (runtime == null) {
            String path = "data/" + id + "/rimeweave/main.js";
            try (InputStream in = ServerAdapter.class.getClassLoader().getResourceAsStream(path)) {
                if (in == null) throw new IllegalStateException("Missing script " + path);
                runtime = new Runtime(new GameHost(server), new String(in.readAllBytes(), StandardCharsets.UTF_8));
                servers.put(server, runtime);
            } catch (Exception e) {
                throw new IllegalStateException("Cannot start " + id, e);
            }
        }
        runtime.tick();
    }

    private String map(String owner, String intermediary, String descriptor, String neo) {
        if (resolver == null) return neo;
        try {
            return (String)Class.forName("net.fabricmc.loader.api.MappingResolver")
                .getMethod("mapMethodName", String.class, String.class, String.class, String.class)
                .invoke(resolver, "intermediary", owner, intermediary, descriptor);
        } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
    }
    private Class<?> type(String intermediary, String neo) {
        try {
            String name = resolver == null ? neo
                : (String) Class.forName("net.fabricmc.loader.api.MappingResolver")
                    .getMethod("mapClassName", String.class, String.class)
                    .invoke(resolver, "intermediary", intermediary);
            return Class.forName(name);
        } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
    }
    private static Object call(Object target, String name, Object... args) {
        Class<?> owner = target instanceof Class<?> ? (Class<?>)target : target.getClass();
        outer: for (Method method : owner.getMethods()) {
            if (!method.getName().equals(name) || method.getParameterCount() != args.length) continue;
            if (target instanceof Class<?> && !Modifier.isStatic(method.getModifiers())) continue;
            Class<?>[] types = method.getParameterTypes();
            for (int i = 0; i < args.length; i++) {
                Class<?> boxed = types[i] == boolean.class ? Boolean.class : types[i];
                if (args[i] != null && !boxed.isInstance(args[i])) continue outer;
            }
            try {
                return method.invoke(target instanceof Class<?> ? null : target, args);
            } catch (InvocationTargetException e) {
                throw new IllegalStateException(owner.getName() + "." + name, e.getCause());
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException(owner.getName() + "." + name, e);
            }
        }
        throw new IllegalStateException("Missing method " + owner.getName() + "." + name);
    }
    private final class GameHost implements Runtime.Host {
        private final Object server;
        GameHost(Object server) { this.server = server; }
        public List<Runtime.Player> players() {
            Object manager = call(server, map("net.minecraft.server.MinecraftServer", "method_3760",
                "()Lnet/minecraft/class_3324;", "getPlayerList"));
            Object list = call(manager, map("net.minecraft.class_3324", "method_14571",
                "()Ljava/util/List;", "getPlayers"));
            List<Runtime.Player> result = new ArrayList<>();
            for (Object player : (List<?>) list) result.add(new GamePlayer(player));
            return result;
        }
        public void sendMessage(String message) {
            for (Runtime.Player player : players()) player.sendMessage(message);
        }
        private final class GamePlayer implements Runtime.Player {
            private final Object player;
            GamePlayer(Object player) { this.player = player; }
            private Object profile() {
                return call(player, map("net.minecraft.class_1657", "method_7334",
                    "()Lcom/mojang/authlib/GameProfile;", "getGameProfile"));
            }
            public String id() { return call(profile(), "getId").toString(); }
            public String name() { return (String)call(profile(), "getName"); }
            public void sendMessage(String message) {
                Class<?> text = type("net.minecraft.class_2561", "net.minecraft.network.chat.Component");
                Object component = call(text, map("net.minecraft.class_2561", "method_43470",
                    "(Ljava/lang/String;)Lnet/minecraft/class_5250;", "literal"), message);
                if (resolver != null) call(player, map("net.minecraft.class_1657", "method_7353",
                    "(Lnet/minecraft/class_2561;Z)V", "sendSystemMessage"), component, false);
                else call(player, "sendSystemMessage", component);
            }
            public void runCommand(String command) {
                Object manager = call(server, map("net.minecraft.server.MinecraftServer", "method_3734",
                    "()Lnet/minecraft/class_2170;", "getCommands"));
                Object source = call(player, map("net.minecraft.class_1297", "method_5671",
                    "()Lnet/minecraft/class_2168;", "createCommandSourceStack"));
                call(manager, map("net.minecraft.class_2170", "method_44252",
                    "(Lnet/minecraft/class_2168;Ljava/lang/String;)V", "performPrefixedCommand"), source, command);
            }
        }
    }
}
