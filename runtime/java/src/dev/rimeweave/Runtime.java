package dev.rimeweave;

import io.github.stefanrichterhuber.quickjswasmjava.QuickJSContext;
import io.github.stefanrichterhuber.quickjswasmjava.QuickJSRuntime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;
import java.util.function.BiConsumer;
import java.util.function.BiFunction;
import java.util.function.Consumer;
import java.util.function.Supplier;
import java.util.function.Function;

/** One QuickJS context per server, entered only on the server thread. */
public final class Runtime implements AutoCloseable {
    public interface Player {
        String id();
        String name();
        void sendMessage(String message);
        void runCommand(String command);
    }
    public interface Host {
        List<? extends Player> players();
        void sendMessage(String message);
        default Player player(String id) {
            for (Player player : players()) if (player.id().equals(id)) return player;
            throw new IllegalStateException("Player no longer online: " + id);
        }
        default Map<String,String> spawnEntity(String type, Map<String,Object> location) {
            throw new UnsupportedOperationException("Entity spawn is unavailable in this host");
        }
        default boolean supportsEvent(String name) { return name.equals("system.tick"); }
        default String game(String operation,String args) {throw new UnsupportedOperationException("Game access unavailable: "+operation);}
        default void spawnParticle(String effect, Map<String,Object> location) { throw new UnsupportedOperationException("Particle spawning unavailable in this host"); }
        default List<String> entityIds(String type) { throw new UnsupportedOperationException("Entity query unavailable"); }
        default String entityState(String id) { throw new UnsupportedOperationException("Entity state unavailable"); }
        default List<String> entityEvents(String id) { throw new UnsupportedOperationException("Entity events unavailable"); }
        default void watchEntityEvents(String type, boolean enabled) { throw new UnsupportedOperationException("Entity events unavailable"); }
        default String held(String player,String hand) {throw new UnsupportedOperationException("Held item unavailable");}
        default int changeHeld(String player,String hand,int amount,boolean repair) {throw new UnsupportedOperationException("Held item durability unavailable");}
        default List<String> equipment(String slots) {throw new UnsupportedOperationException("Equipment snapshots unavailable");}
        default List<String> contentEvents() {throw new UnsupportedOperationException("Content events unavailable");}
        default void watchContentEvents(boolean enabled) {throw new UnsupportedOperationException("Content events unavailable");}
        default void triggerEntityEvent(String id, String event) { throw new UnsupportedOperationException("Entity events unavailable"); }
    }
    private final QuickJSRuntime engine;
    private final QuickJSContext context;
    private final Host host;
    private final Set<String> watchedEvents = new HashSet<>();

    public Runtime(Host host, String source) {
        this.host = host;
        engine = new QuickJSRuntime();
        context = engine.createContext();
        context.setGlobal("__rwSupportsEvent", (Function<String,Boolean>) host::supportsEvent);
        context.setGlobal("__rwGame", (BiFunction<String,String,String>)host::game);
        context.setGlobal("__rwWatchEvent", (BiConsumer<String,Boolean>) (name,enabled) -> { if(enabled) watchedEvents.add(name); else watchedEvents.remove(name); });
        context.setGlobal("__rwSend", (Consumer<String>) host::sendMessage);
        context.setGlobal("__rwSpawn", (BiFunction<String, Map<String,Object>, Map<String,String>>) host::spawnEntity);
        context.setGlobal("__rwParticle", (BiConsumer<String,Map<String,Object>>) host::spawnParticle);
        context.setGlobal("__rwEntities", (Function<String,List<String>>) host::entityIds);
        context.setGlobal("__rwEntityState", (Function<String,String>) host::entityState);
        context.setGlobal("__rwEntityEvents", (Function<String,List<String>>) host::entityEvents);
        context.setGlobal("__rwWatchEntityEvents", (BiConsumer<String,Boolean>) host::watchEntityEvents);
        context.setGlobal("__rwHeld",(BiFunction<String,String,String>)host::held);
        context.setGlobal("__rwChangeHeld",(Function<String,Integer>)input->{String[] args=input.split("\\t");return host.changeHeld(args[0],args[1],Integer.parseInt(args[2]),Boolean.parseBoolean(args[3]));});
        context.setGlobal("__rwEquipment", (Function<String,List<String>>) host::equipment);
        context.setGlobal("__rwContentEvents", (Supplier<List<String>>) host::contentEvents);
        context.setGlobal("__rwWatchContentEvents", (Consumer<Boolean>) host::watchContentEvents);
        context.setGlobal("__rwEntityEvent", (BiConsumer<String,String>) host::triggerEntityEvent);
        context.setGlobal("__rwPlayers", (Supplier<List<Map<String, String>>>) () -> {
            List<Map<String, String>> result = new ArrayList<>();
            for (Player player : host.players()) result.add(Map.of("id", player.id(), "name", player.name()));
            return result;
        });
        context.setGlobal("__rwPlayerSend", (BiConsumer<String, String>) (id, message) ->
            player(id).sendMessage(message));
        context.setGlobal("__rwPlayerCommand", (BiConsumer<String, String>) (id, command) ->
            player(id).runCommand(command));
        try {
            context.eval("""
                (function() {
                  let now = 0, nextId = 1;
                  const timers = new Map();
                  function entity(id,typeId) { return { id, typeId,
                    get state() { return __rwEntityState(id) ?? undefined; },
                    triggerEvent(event) { __rwEntityEvent(id,event.includes(':')?event:typeId.split(':')[0]+':'+event); }
                  }; }
                  globalThis.__rimeweaveNative = {
                    events: {supports: name => __rwSupportsEvent(name), watch: (name,enabled) => __rwWatchEvent(name,enabled)},
                    world: {
                      __game(operation,args){return __rwGame(operation,args);},
                      __entityHandle(id,type,name){return Object.assign(entity(id,type),name===undefined?{}:{name,sendMessage:s=>__rwPlayerSend(id,s),runCommand:s=>__rwPlayerCommand(id,s)});},
                      sendMessage(message) { __rwSend(message); },
                      spawnParticle(effect, location, variables) { __rwParticle(effect, {...location,variables:JSON.stringify(variables)}); },
                      spawnEntity(type, location) { const value=__rwSpawn(type, location); return entity(value.id,value.typeId); },
                      getEntities(type) { return __rwEntities(type).map(id=>entity(id,type)); },
                      __held(player,hand){return __rwHeld(player,hand);},
                      __changeHeld(player,hand,amount,repair){return __rwChangeHeld([player,hand,amount,repair].join('\\t'));},
                      __equipment(slots){return __rwEquipment(slots);},
                      __contentEvents(){return __rwContentEvents();},
                      __watchContentEvents(enabled){__rwWatchContentEvents(enabled);},
                      __entityEvents(id) { return __rwEntityEvents(id); },
                      __watchEntityEvents(type,enabled) { __rwWatchEntityEvents(type,enabled); },
                      getPlayers() {
                        return __rwPlayers().map(p => ({
                          id: p.id, name: p.name,
                          sendMessage(message) { __rwPlayerSend(p.id, message); },
                          runCommand(command) { __rwPlayerCommand(p.id, command); }
                        }));
                      }
                    },
                    system: {
                      runInterval(callback, interval) {
                        if (typeof callback !== 'function' || !Number.isInteger(interval) ||
                            interval < 1 || interval > 2147483647)
                          throw new Error('runInterval requires a function and a positive integer');
                        const id = nextId++;
                        timers.set(id, {callback, interval, next: now + interval});
                        return id;
                      },
                      clearRun(id) { timers.delete(id); }
                    }
                  };
                  globalThis.__rimeweaveTick = function() {
                    now++;
                    for (const [id, timer] of [...timers]) {
                      if (timers.get(id) === timer && timer.next <= now) {
                        timer.next = now + timer.interval;
                        timer.callback();
                      }
                    }
                  };
                })();
                """);
            context.eval(source);
        } catch (RuntimeException e) {
            try { close(); } catch (Exception close) { e.addSuppressed(close); }
            throw e;
        }
    }
    private Player player(String id) {
        return host.player(id);
    }
    public boolean watches(String name) { return watchedEvents.contains(name); }
    public boolean dispatch(String name, String payload) {
        if (!watchedEvents.contains(name)) return false;
        try { return Boolean.TRUE.equals(context.invoke("__rimeweaveDispatch", name, payload)); }
        catch (NoSuchMethodException e) { throw new IllegalStateException(e); }
    }
    public void tick() {
        dispatch("system.tick", "");
        try {
            context.invoke("__rimeweaveTick");
            while (context.poll()) {}
        } catch (NoSuchMethodException e) { throw new IllegalStateException(e); }
    }
    public void close() throws Exception {
        try { context.eval("globalThis.__rimeweaveDispose?.()"); }
        finally { try { context.close(); } finally { engine.close(); } }
    }
}
