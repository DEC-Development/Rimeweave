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
import java.util.HashMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import java.util.function.Consumer;
import java.util.function.Function;

/** Loader integration uses the public event APIs and Fabric's mapping resolver. */
public final class ServerAdapter {
    private final String target;
    private final String id;
    private final Object resolver;
    private final Map<Object, List<Runnable>> pendingBreaks = new IdentityHashMap<>();
    private final Map<Object, Runtime> servers = new IdentityHashMap<>();
    private record Mapping(String owner, String name, String descriptor) {}
    private final Map<Mapping,String> mappedNames = new ConcurrentHashMap<>();
    private final Map<String,Class<?>> mappedClasses = new ConcurrentHashMap<>();
    private static final Predicate<Object> ALL_ENTITIES = entity -> true;
    private record Invocation(String name, boolean isStatic, List<Class<?>> arguments) {}
    private static final ClassValue<Map<Invocation,Method>> METHODS = new ClassValue<>() {
        @Override protected Map<Invocation,Method> computeValue(Class<?> owner) { return new ConcurrentHashMap<>(); }
    };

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
                String connections = "net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents";
                adapter.fabricCallback(connections, "JOIN", "Join", args -> {
                    adapter.connectionEvent(args[2], adapter.connectionPlayer(args[0]), "player.join");
                    return null;
                });
                adapter.fabricCallback(connections, "DISCONNECT", "Disconnect", args -> {
                    adapter.connectionEvent(args[1], adapter.connectionPlayer(args[0]), "player.leave");
                    return null;
                });
                String blocks = "net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents";
                adapter.fabricCallback(blocks, "BEFORE", "Before", args ->
                    !adapter.blockEvent(args[1], args[0], args[2], args[3], "block.break.before"));
                adapter.fabricCallback(blocks, "AFTER", "After", args -> {
                    adapter.blockEvent(args[1], args[0], args[2], args[3], "block.break.after");
                    return null;
                });
                adapter.fabricCallback("net.fabricmc.fabric.api.event.player.UseItemCallback","EVENT","", args -> {
                    Object stack=adapter.heldItem(args[0],args[2]);
                    boolean canceled=adapter.serverInteraction(args[0],args[1]) &&
                        adapter.itemUse(args[0],stack);
                    return call(adapter.type("net.minecraft.class_1271","net.minecraft.world.InteractionResultHolder"),
                        adapter.map("net.minecraft.class_1271",canceled?"method_22431":"method_22430",
                            "(Ljava/lang/Object;)Lnet/minecraft/class_1271;",canceled?"fail":"pass"),stack);
                });
                adapter.fabricCallback("net.fabricmc.fabric.api.event.player.UseBlockCallback","EVENT","", args -> {
                    boolean canceled=false;
                    if(adapter.serverInteraction(args[0],args[1])) {
                        Object pos=call(args[3],adapter.map("net.minecraft.class_3965","method_17777","()Lnet/minecraft/class_2338;","getBlockPos"));
                        canceled=adapter.blockInteraction(args[0],args[1],pos);
                    }
                    return adapter.interactionResult(canceled);
                });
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
                String playerEvents = "net.neoforged.neoforge.event.entity.player.PlayerEvent$";
                add.invoke(bus, Class.forName(playerEvents + "PlayerLoggedInEvent"), (Consumer<Object>) event -> {
                    Object player = call(event, "getEntity");
                    adapter.connectionEvent(adapter.playerServer(player), player, "player.join");
                });
                add.invoke(bus, Class.forName(playerEvents + "PlayerLoggedOutEvent"), (Consumer<Object>) event -> {
                    Object player = call(event, "getEntity");
                    adapter.connectionEvent(adapter.playerServer(player), player, "player.leave");
                });
                add.invoke(bus, Class.forName("net.neoforged.neoforge.event.level.BlockEvent$BreakEvent"), (Consumer<Object>) event -> {
                    if (Boolean.TRUE.equals(call(event, "isCanceled"))) return;
                    Object player = call(event, "getPlayer"), level = call(event, "getLevel");
                    if (!adapter.serverInteraction(player, level)) return;
                    Object pos = call(event, "getPos"), state = call(event, "getState");
                    Object server = adapter.playerServer(player);
                    Runtime runtime = adapter.ensureRuntime(server);
                    if (!runtime.watches("block.break.before") && !runtime.watches("block.break.after")) return;
                    String snapshot = adapter.blockSnapshot(player, level, pos, state);
                    if (runtime.dispatch("block.break.before", snapshot)) {
                        call(event, "setCanceled", true);
                    } else if (runtime.watches("block.break.after")) {
                        // BreakEvent precedes removal. Later listeners can still cancel it.
                        adapter.pendingBreaks.computeIfAbsent(server, key -> new ArrayList<>()).add(() -> {
                            if (Boolean.TRUE.equals(call(event, "isCanceled"))) return;
                            Object current = call(level, "getBlockState", pos);
                            if (call(current, "getBlock") != call(state, "getBlock"))
                                runtime.dispatch("block.break.after", snapshot);
                        });
                    }
                });
                String interactions="net.neoforged.neoforge.event.entity.player.PlayerInteractEvent$";
                add.invoke(bus,Class.forName(interactions+"RightClickItem"),(Consumer<Object>)event->{
                    if(Boolean.TRUE.equals(call(event,"isCanceled")))return;
                    Object player=call(event,"getEntity"),level=call(event,"getLevel");
                    if(adapter.serverInteraction(player,level)&&adapter.itemUse(player,call(event,"getItemStack")))adapter.cancelInteraction(event);
                });
                add.invoke(bus,Class.forName(interactions+"RightClickBlock"),(Consumer<Object>)event->{
                    if(Boolean.TRUE.equals(call(event,"isCanceled")))return;
                    Object player=call(event,"getEntity"),level=call(event,"getLevel");
                    if(adapter.serverInteraction(player,level)&&adapter.blockInteraction(player,level,call(event,"getPos")))adapter.cancelInteraction(event);
                });
            }
            try {
                Class<?> events=Class.forName("rimeweave.mod_"+id+".GameEvents");
                call(events,"register",(java.util.function.BiFunction<Object,String[],Boolean>)(server,event)->{
                    Runtime runtime=adapter.servers.get(server);
                    return runtime!=null&&runtime.dispatch(event[0],event[1]);
                });
            } catch(ClassNotFoundException ignored) { /* Internal runtime test host has no generated game classes. */ }
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("Failed to register Rimeweave " + target + " adapter", e);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to initialize Rimeweave " + target + " adapter", e);
        }
    }

    private void stop(Object server) {
        pendingBreaks.remove(server);
        Runtime runtime = servers.remove(server);
        if (runtime != null) {
            try { runtime.close(); } catch (Exception e) { throw new IllegalStateException(e); }
        }
    }

    private void fabric(String owner, String name, Consumer<Object> action) throws Exception {
        String callback = switch (name) {
            case "END_SERVER_TICK" -> "EndTick";
            case "SERVER_STOPPED" -> "ServerStopped";
            default -> throw new IllegalArgumentException(name);
        };
        fabricCallback(owner, name, callback, args -> { action.accept(args[0]); return null; });
    }

    private void fabricCallback(String owner, String name, String callback, Function<Object[],Object> action) throws Exception {
        Object event = Class.forName(owner).getField(name).get(null);
        Method register = Class.forName("net.fabricmc.fabric.api.event.Event").getMethod("register", Object.class);
        Class<?> listener = Class.forName(callback.isEmpty()?owner:owner + "$" + callback);
        Object proxy = Proxy.newProxyInstance(listener.getClassLoader(), new Class<?>[] { listener },
            (obj, method, args) -> {
                if (method.getDeclaringClass() == Object.class) return switch (method.getName()) {
                    case "toString" -> "Rimeweave " + id;
                    case "hashCode" -> System.identityHashCode(obj);
                    case "equals" -> obj == args[0];
                    default -> null;
                };
                return action.apply(args);
            });
        register.invoke(event, proxy);
    }

    private Runtime ensureRuntime(Object server) {
        Runtime runtime = servers.get(server);
        if (runtime == null) {
            String path = "data/" + id + "/rimeweave/main.js";
            try (InputStream in = ServerAdapter.class.getClassLoader().getResourceAsStream(path)) {
                if (in == null) throw new IllegalStateException("Missing script " + path);
                runtime = new Runtime(new GameHost(server), new String(in.readAllBytes(), StandardCharsets.UTF_8), id);
                servers.put(server, runtime);
            } catch (Exception e) {
                throw new IllegalStateException("Cannot start " + id, e);
            }
        }
        return runtime;
    }
    private void onTick(Object server) {
        List<Runnable> checks = pendingBreaks.remove(server);
        if (checks != null) checks.forEach(Runnable::run);
        ensureRuntime(server).tick();
    }

    private Object playerServer(Object player) {
        return call(player,map("net.minecraft.class_1297","method_5682","()Lnet/minecraft/server/MinecraftServer;","getServer"));
    }
    private Object field(Class<?> owner, String intermediaryOwner, String intermediary, String descriptor, String neo, Object receiver) {
        try {
            String name = resolver == null ? neo : (String) Class.forName("net.fabricmc.loader.api.MappingResolver")
                .getMethod("mapFieldName",String.class,String.class,String.class,String.class)
                .invoke(resolver,"intermediary",intermediaryOwner,intermediary,descriptor);
            return owner.getField(name).get(receiver);
        } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
    }
    private Object connectionPlayer(Object handler) {
        return field(handler.getClass(),"net.minecraft.class_3244","field_14140","Lnet/minecraft/class_3222;","player",handler);
    }
    private String playerSnapshot(Object player) {
        Object profile = call(player,map("net.minecraft.class_1657","method_7334","()Lcom/mojang/authlib/GameProfile;","getGameProfile"));
        return call(profile,"getId") + "\t" + call(profile,"getName");
    }
    private void connectionEvent(Object server, Object player, String name) {
        if (server == null) return;
        Runtime runtime = name.equals("player.join") ? ensureRuntime(server) : servers.get(server);
        if (runtime != null && runtime.watches(name)) runtime.dispatch(name, playerSnapshot(player));
    }
    private boolean serverInteraction(Object player,Object level) {
        return !Boolean.TRUE.equals(field(level.getClass(),"net.minecraft.class_1937","field_9236","Z","isClientSide",level))
            && !Boolean.TRUE.equals(call(player,map("net.minecraft.class_1297","method_7325","()Z","isSpectator")))
            && playerServer(player)!=null;
    }
    private Object heldItem(Object player,Object hand) {
        return call(player,map("net.minecraft.class_1309","method_5998","(Lnet/minecraft/class_1268;)Lnet/minecraft/class_1799;","getItemInHand"),hand);
    }
    private Object interactionResult(boolean canceled) {
        return field(type("net.minecraft.class_1269","net.minecraft.world.InteractionResult"),"net.minecraft.class_1269",
            canceled?"field_5814":"field_5811","Lnet/minecraft/class_1269;",canceled?"FAIL":"PASS",null);
    }
    private void cancelInteraction(Object event) {
        call(event,"setCancellationResult",interactionResult(true));
        call(event,"setCanceled",true);
    }
    private boolean blockInteraction(Object player,Object level,Object pos) {
        Object state=call(level,map("net.minecraft.class_1922","method_8320","(Lnet/minecraft/class_2338;)Lnet/minecraft/class_2680;","getBlockState"),pos);
        return blockEvent(player,level,pos,state,"block.interact.before");
    }
    private boolean itemUse(Object player,Object stack) {
        Runtime runtime=ensureRuntime(playerServer(player));
        if(!runtime.watches("item.use.before"))return false;
        Object item=call(stack,map("net.minecraft.class_1799","method_7909","()Lnet/minecraft/class_1792;","getItem"));
        Object registry=field(type("net.minecraft.class_7923","net.minecraft.core.registries.BuiltInRegistries"),"net.minecraft.class_7923","field_41178","Lnet/minecraft/class_7922;","ITEM",null);
        Object itemId=call(registry,map("net.minecraft.class_2378","method_10221","(Ljava/lang/Object;)Lnet/minecraft/class_2960;","getKey"),item);
        Object count=call(stack,map("net.minecraft.class_1799","method_7947","()I","getCount"));
        return runtime.dispatch("item.use.before",playerSnapshot(player)+"\t"+itemId+"\t"+count);
    }
    private boolean blockEvent(Object player, Object level, Object pos, Object state, String name) {
        Object server = playerServer(player);
        if (server == null) return false;
        Runtime runtime = ensureRuntime(server);
        if (!runtime.watches(name)) return false;
        return runtime.dispatch(name, blockSnapshot(player, level, pos, state));
    }
    private String blockSnapshot(Object player, Object level, Object pos, Object state) {
        Object block = call(state,map("net.minecraft.class_4970$class_4971","method_26204","()Lnet/minecraft/class_2248;","getBlock"));
        Object blockRegistry = field(type("net.minecraft.class_7923","net.minecraft.core.registries.BuiltInRegistries"),"net.minecraft.class_7923","field_41175","Lnet/minecraft/class_7922;","BLOCK",null);
        Object blockId = call(blockRegistry,map("net.minecraft.class_2378","method_10221","(Ljava/lang/Object;)Lnet/minecraft/class_2960;","getKey"),block);
        Object dimension = call(level,map("net.minecraft.class_1937","method_27983","()Lnet/minecraft/class_5321;","dimension"));
        Object dimensionId = call(dimension,map("net.minecraft.class_5321","method_29177","()Lnet/minecraft/class_2960;","location"));
        Object x = call(pos,map("net.minecraft.class_2382","method_10263","()I","getX"));
        Object y = call(pos,map("net.minecraft.class_2382","method_10264","()I","getY"));
        Object z = call(pos,map("net.minecraft.class_2382","method_10260","()I","getZ"));
        return playerSnapshot(player)+"\t"+blockId+"\t"+dimensionId+"\t"+x+"\t"+y+"\t"+z;
    }

    private String map(String owner, String intermediary, String descriptor, String neo) {
        if (resolver == null) return neo;
        return mappedNames.computeIfAbsent(new Mapping(owner, intermediary, descriptor), key -> {
            try {
                return (String)Class.forName("net.fabricmc.loader.api.MappingResolver")
                    .getMethod("mapMethodName", String.class, String.class, String.class, String.class)
                    .invoke(resolver, "intermediary", key.owner(), key.name(), key.descriptor());
            } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
        });
    }
    private Class<?> type(String intermediary, String neo) {
        return mappedClasses.computeIfAbsent(resolver == null ? neo : intermediary, ignored -> {
            try {
                String name = resolver == null ? neo
                    : (String) Class.forName("net.fabricmc.loader.api.MappingResolver")
                        .getMethod("mapClassName", String.class, String.class)
                        .invoke(resolver, "intermediary", intermediary);
                return Class.forName(name);
            } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
        });
    }
    private static Object call(Object target, String name, Object... args) {
        boolean isStatic = target instanceof Class<?>;
        Class<?> owner = isStatic ? (Class<?>)target : target.getClass();
        Class<?>[] types = new Class<?>[args.length];
        for (int i=0; i<args.length; i++) types[i]=args[i]==null?Void.class:args[i].getClass();
        Method method=METHODS.get(owner).computeIfAbsent(new Invocation(name,isStatic,List.of(types)),
            ignored -> resolveMethod(owner,name,isStatic,args));
        try { return method.invoke(isStatic ? null : target,args); }
        catch (InvocationTargetException e) { throw new IllegalStateException(owner.getName() + "." + name, e.getCause()); }
        catch (ReflectiveOperationException e) { throw new IllegalStateException(owner.getName() + "." + name, e); }
    }
    private static Method resolveMethod(Class<?> owner, String name, boolean isStatic, Object[] args) {
        outer: for (Method method : owner.getMethods()) {
            if (!method.getName().equals(name) || method.getParameterCount()!=args.length) continue;
            if (isStatic && !Modifier.isStatic(method.getModifiers())) continue;
            Class<?>[] types=method.getParameterTypes();
            for (int i=0;i<args.length;i++) {
                Class<?> boxed=types[i].isPrimitive()?java.lang.invoke.MethodType.methodType(types[i]).wrap().returnType():types[i];
                if(args[i]==null?types[i].isPrimitive():!boxed.isInstance(args[i])) continue outer;
            }
            return method;
        }
        throw new IllegalStateException("Missing method " + owner.getName() + "." + name);
    }
    private final class GameHost implements Runtime.Host {
        private final Object server;
        private final Map<String,Object> entityTypes=new HashMap<>();
        GameHost(Object server) { this.server = server; }
        public String game(String operation,String args) {
            try {return (String)call(Class.forName("rimeweave.mod_"+id+".GameAccess"),"invoke",server,operation,args);}
            catch(ClassNotFoundException e){throw new IllegalStateException("Game access has not been compiled",e);}
        }
        private Object playerManager() {
            return call(server, map("net.minecraft.server.MinecraftServer", "method_3760",
                "()Lnet/minecraft/class_3324;", "getPlayerList"));
        }
        public Runtime.Player player(String id) {
            Object player=call(playerManager(),map("net.minecraft.class_3324","method_14602",
                "(Ljava/util/UUID;)Lnet/minecraft/class_3222;","getPlayer"),java.util.UUID.fromString(id));
            if(player==null)throw new IllegalStateException("Player no longer online: "+id);
            return new GamePlayer(player);
        }
        public void sendHud(String playerId,String frame) {
            Object player=call(playerManager(),map("net.minecraft.class_3324","method_14602","(Ljava/util/UUID;)Lnet/minecraft/class_3222;","getPlayer"),java.util.UUID.fromString(playerId));
            if(player==null)return;
            try {call(Class.forName("rimeweave.mod_"+id+".HudPackets"),"send",player,frame);}
            catch(ClassNotFoundException e){throw new IllegalStateException("HUD has not been compiled",e);}
        }
        public List<Runtime.Player> players() {
            Object list = call(playerManager(), map("net.minecraft.class_3324", "method_14571",
                "()Ljava/util/List;", "getPlayers"));
            List<Runtime.Player> result = new ArrayList<>();
            // PlayerList retains removed players until respawn; their level handles are already gone.
            String removed = map("net.minecraft.class_1297", "method_31481", "()Z", "isRemoved");
            for (Object player : (List<?>) list)
                if (!Boolean.TRUE.equals(call(player, removed))) result.add(new GamePlayer(player));
            return result;
        }
        public boolean supportsEvent(String name) {
            return switch (name) {
                case "system.tick", "player.join", "player.leave", "block.break.before", "block.break.after", "block.place.after", "block.interact.before", "item.use.before" -> true;
                case "entity.hurt.before", "entity.hurt.after", "entity.death", "entity.load", "entity.unload" -> true;
                case "entity.spawn" -> target.equals("neoforge");
                default -> false;
            };
        }
        public void spawnParticle(String effect, Map<String,Object> location) {
            try {
                Class<?> effects = Class.forName("rimeweave.mod_" + id + ".ParticleEffects");
                call(effects, "spawn", server, effect, String.valueOf(location.get("dimension")),
                    ((Number)location.get("x")).doubleValue(), ((Number)location.get("y")).doubleValue(), ((Number)location.get("z")).doubleValue(), String.valueOf(location.get("variables")));
            } catch (ClassNotFoundException e) { throw new IllegalArgumentException("No particle resources registered for " + id, e); }
        }
        public void sendMessage(String message) {
            for (Runtime.Player player : players()) player.sendMessage(message);
        }
        public Map<String,String> spawnEntity(String entityType, Map<String,Object> location) {
            String dim = String.valueOf(location.get("dimension"));
            String field = switch(dim) {
                case "overworld" -> "OVERWORLD";
                case "nether" -> "NETHER";
                case "end" -> "END";
                default -> throw new IllegalArgumentException("Unsupported dimension: " + dim);
            };
            String inter = switch(dim) {
                case "overworld" -> "field_25179";
                case "nether" -> "field_25180";
                case "end" -> "field_25181";
                default -> throw new IllegalArgumentException("Unsupported dimension: " + dim);
            };
            Class<?> levelType = type("net.minecraft.class_1937", "net.minecraft.world.level.Level");
            try {
                String fieldName = resolver == null ? field : (String) Class.forName("net.fabricmc.loader.api.MappingResolver")
                    .getMethod("mapFieldName", String.class, String.class, String.class, String.class)
                    .invoke(resolver, "intermediary", "net.minecraft.class_1937", inter, "Lnet/minecraft/class_5321;");
                Object key = levelType.getField(fieldName).get(null);
                Object level = call(server, map("net.minecraft.server.MinecraftServer", "method_3847", "(Lnet/minecraft/class_5321;)Lnet/minecraft/class_3218;", "getLevel"), key);
                if (level == null) throw new IllegalStateException("Dimension not loaded: " + dim);
                Object entityTypeObject = entityType(entityType);
                Object entity = call(entityTypeObject, map("net.minecraft.class_1299", "method_5883", "(Lnet/minecraft/class_1937;)Lnet/minecraft/class_1297;", "create"), level);
                if (entity == null) throw new IllegalStateException("Could not create entity: " + entityType);
                double x = ((Number)location.get("x")).doubleValue(), y = ((Number)location.get("y")).doubleValue(), z = ((Number)location.get("z")).doubleValue();
                if (!Double.isFinite(x) || !Double.isFinite(y) || !Double.isFinite(z)) throw new IllegalArgumentException("Invalid spawn position");
                call(entity, map("net.minecraft.class_1297", "method_24203", "(DDD)V", "moveTo"), x, y, z);
                Object added = call(level, map("net.minecraft.class_1945", "method_8649", "(Lnet/minecraft/class_1297;)Z", "addFreshEntity"), entity);
                if (!Boolean.TRUE.equals(added)) throw new IllegalStateException("Entity spawn rejected: " + entityType);
                String id = (String) call(entity, map("net.minecraft.class_1297", "method_5845", "()Ljava/lang/String;", "getStringUUID"));
                return Map.of("id", id, "typeId", entityType);
            } catch (ReflectiveOperationException e) { throw new IllegalStateException("Could not resolve dimension " + dim, e); }
        }
        private Iterable<?> levels() {
            return (Iterable<?>)call(server,map("net.minecraft.server.MinecraftServer","method_3738","()Ljava/lang/Iterable;","getAllLevels"));
        }
        private Object entity(String id) {
            java.util.UUID uuid=java.util.UUID.fromString(id);
            for(Object level:levels()) {
                Object entity=call(level,map("net.minecraft.class_3218","method_14190","(Ljava/util/UUID;)Lnet/minecraft/class_1297;","getEntity"),uuid);
                if(entity!=null)return entity;
            }
            throw new IllegalStateException("Entity no longer loaded: "+id);
        }
        private Object entityType(String id) {
            if(!id.matches("[a-z0-9_.-]+:[a-z0-9_./-]+"))throw new IllegalArgumentException("Expected namespaced entity type");
            return entityTypes.computeIfAbsent(id,name -> {
                Object found=call(type("net.minecraft.class_1299","net.minecraft.world.entity.EntityType"),
                    map("net.minecraft.class_1299","method_5898","(Ljava/lang/String;)Ljava/util/Optional;","byString"),name);
                return ((java.util.Optional<?>)found).orElseThrow(()->new IllegalArgumentException("Unknown entity type: "+name));
            });
        }
        public List<String> entityIds(String entityType) {
            Object wanted=entityType(entityType);
            String query=map("net.minecraft.class_3218","method_18198","(Lnet/minecraft/class_5575;Ljava/util/function/Predicate;)Ljava/util/List;","getEntities");
            String uuid=map("net.minecraft.class_1297","method_5845","()Ljava/lang/String;","getStringUUID");
            List<String> ids=new ArrayList<>();
            for(Object level:levels()) for(Object entity:(Iterable<?>)call(level,query,wanted,ALL_ENTITIES))
                ids.add((String)call(entity,uuid));
            return ids;
        }
        public String entityState(String id) {
            Object entity=entity(id);
            try {entity.getClass().getMethod("rimeweaveState");}
            catch(NoSuchMethodException e){return null;}
            return (String)call(entity,"rimeweaveState");
        }
        private Class<?> contentEventsType() {
            try { return Class.forName("rimeweave.mod_" + id + ".ContentEvents"); }
            catch (ClassNotFoundException e) {throw new IllegalStateException("No content registered for " + id,e);}
        }
        public String held(String player,String hand) {return String.valueOf(call(contentEventsType(),"held",server,player,hand));}
        public int changeHeld(String player,String hand,int amount,boolean repair) {return ((Number)call(contentEventsType(),"changeHeld",server,player,hand,amount,repair)).intValue();}
        public List<String> equipment(String slots) {return ((List<?>)call(contentEventsType(),"equipment",server,slots)).stream().map(String::valueOf).toList();}
        public List<String> contentEvents() {return ((List<?>)call(contentEventsType(),"drain",server)).stream().map(String::valueOf).toList();}
        public void watchContentEvents(boolean enabled) {call(contentEventsType(),"watch",server,enabled);}
        private Class<?> entityEventsType(String typeId) {
            String namespace=typeId.split(":",2)[0];
            try {return Class.forName("rimeweave.mod_"+namespace+".EntityEvents");}
            catch(ClassNotFoundException e){throw new IllegalArgumentException("Code bindings require an SDK custom entity: "+typeId,e);}
        }
        public List<String> entityEvents(String typeId) {
            return ((List<?>)call(entityEventsType(typeId),"drain",server,typeId)).stream().map(String::valueOf).toList();
        }
        public void watchEntityEvents(String typeId,boolean enabled) {call(entityEventsType(typeId),"watch",server,typeId,enabled);}
        public void triggerEntityEvent(String id,String event) {call(entity(id),"rimeweaveEvent",event);}
        private final class GamePlayer implements Runtime.Player {
            private final Object player;
            private Object profile;
            GamePlayer(Object player) { this.player = player; }
            private Object profile() {
                if(profile==null) profile=call(player, map("net.minecraft.class_1657", "method_7334",
                    "()Lcom/mojang/authlib/GameProfile;", "getGameProfile"));
                return profile;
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
