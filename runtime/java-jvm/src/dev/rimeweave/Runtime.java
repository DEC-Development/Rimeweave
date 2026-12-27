package dev.rimeweave;

import java.io.IOException;
import java.lang.ref.Cleaner;
import java.nio.file.Files;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;

public final class Runtime implements AutoCloseable {
  public interface Player {
    String id(); String name(); void sendMessage(String message); void runCommand(String command);
  }
  public interface Host {
    List<? extends Player> players(); void sendMessage(String message);
    default Player player(String id) {
      for (Player player : players()) if (player.id().equals(id)) return player;
      throw new IllegalStateException("Player no longer online: " + id);
    }
    default Map<String,String> spawnEntity(String type,Map<String,Object> location) {throw new UnsupportedOperationException("Entity spawn unavailable");}
    default boolean supportsEvent(String name) { return name.equals("system.tick"); }
    default String game(String operation,String args) {throw new UnsupportedOperationException("Game access unavailable: "+operation);}
    default void spawnParticle(String effect, Map<String,Object> location) { throw new UnsupportedOperationException("Particle spawning unavailable in this host"); }
    default List<String> entityIds(String type) {throw new UnsupportedOperationException("Entity query unavailable");}
    default String entityState(String id) {throw new UnsupportedOperationException("Entity state unavailable");}
    default List<String> entityEvents(String id) {throw new UnsupportedOperationException("Entity events unavailable");}
    default void watchEntityEvents(String type,boolean enabled) {throw new UnsupportedOperationException("Entity events unavailable");}
    default String held(String player,String hand) {throw new UnsupportedOperationException("Held item unavailable");}
    default int changeHeld(String player,String hand,int amount,boolean repair) {throw new UnsupportedOperationException("Held item durability unavailable");}
    default void sendHud(String player,String frame){throw new UnsupportedOperationException("HUD unavailable");}
    default List<String> equipment(String slots) {throw new UnsupportedOperationException("Equipment snapshots unavailable");}
    default List<String> contentEvents() {throw new UnsupportedOperationException("Content events unavailable");}
    default void watchContentEvents(boolean enabled) {throw new UnsupportedOperationException("Content events unavailable");}
    default void triggerEntityEvent(String id,String event) {throw new UnsupportedOperationException("Entity events unavailable");}
  }

  static {
    String name = System.mapLibraryName("rwgame");
    try (var in = Runtime.class.getResourceAsStream(name)) {
      if (in == null) throw new IOException("Missing AOT library " + name);
      // Each mod's private class loader needs its own absolute library path.
      var dir = Files.createTempDirectory("rwgame-");
      dir.toFile().deleteOnExit();
      var file = dir.resolve(name);
      Files.copy(in, file);
      file.toFile().deleteOnExit();
      System.load(file.toAbsolutePath().toString());
    } catch (IOException e) {
      throw new ExceptionInInitializerError(e);
    }
  }

  private static final Cleaner CLEANER = Cleaner.create();
  private final Cleaner.Cleanable cleanable;
  private final Host host;
  private final Set<String> watchedEvents = new HashSet<>();
  // Host queues are keyed by entity type, with null for the content queue.
  private final Set<String> watchedQueues = new HashSet<>();
  private boolean closed;
  private long handle;

  private native long nativeInit();
  private native boolean nativeDispatch(long handle, byte[] name, byte[] payload);
  private native void nativeTick(long handle, boolean dispatchTick);
  private native void nativeClose(long handle);
  private static native void nativeRelease(long handle);

  public Runtime(Host host) {
    this.host = Objects.requireNonNull(host);
    try {
      long allocated = nativeInit();
      handle = allocated;
      // Capture only the pointer. A forgotten Runtime must never run host code on the cleaner thread.
      cleanable = CLEANER.register(this, () -> nativeRelease(allocated));
    } catch (Throwable failure) {
      if (handle != 0) nativeRelease(handle);
      clearWatches(failure);
      throw failure;
    }
  }

  public synchronized boolean watches(String name) { return watchedEvents.contains(name); }
  public synchronized boolean dispatch(String name, String payload) {
    return handle != 0 && watches(name) && nativeDispatch(handle, utf8(name), utf8(payload));
  }
  public synchronized void tick() {
    if (handle != 0) nativeTick(handle, watches("system.tick"));
  }
  @Override public synchronized void close() {
    if (handle == 0) return;
    long closing = handle;
    handle = 0;
    closed = true;
    Throwable failure = null;
    try { nativeClose(closing); }
    catch (Throwable error) { failure = error; throw error; }
    finally {
      cleanable.clean();
      clearWatches(failure);
    }
  }

  // Initialization or disposal can fail partway through registering or removing queues.
  private void clearWatches(Throwable failure) {
    watchedEvents.clear();
    Throwable first = failure;
    for (String type : watchedQueues) {
      try { setHostWatch(type, false); }
      catch (Throwable error) {
        if (first == null) first = error;
        else if (first != error) first.addSuppressed(error);
      }
    }
    watchedQueues.clear();
    if (failure == null && first != null) throw new IllegalStateException("Failed to disable host watches", first);
  }

  // V uses standard UTF-8, whereas JNI's string helpers use modified UTF-8.
  private static String text(byte[] value) { return new String(value, UTF_8); }
  private static byte[] utf8(String value) { return value == null ? null : value.getBytes(UTF_8); }
  private static byte[][] strings(List<String> values) {
    byte[][] result = new byte[values.size()][];
    int i = 0;
    for (String value : values) result[i++] = utf8(value);
    return result;
  }

  private byte[] describeFailure(Throwable error) { return utf8(error.toString()); }
  private void fail(byte[] message) { throw new IllegalStateException(text(message)); }

  private boolean supportsEvent(byte[] name) { return host.supportsEvent(text(name)); }
  private void watchEvent(byte[] name, boolean enabled) {
    if (enabled) {
      if (!closed) watchedEvents.add(text(name));
    } else watchedEvents.remove(text(name));
  }
  private byte[] game(byte[] operation, byte[] args) { return utf8(host.game(text(operation), text(args))); }
  private void sendMessage(byte[] message) { host.sendMessage(text(message)); }
  private void spawnParticle(byte[] effect, double x, double y, double z, byte[] dimension, byte[] variables) {
    host.spawnParticle(text(effect), Map.of("x", x, "y", y, "z", z,
        "dimension", text(dimension), "variables", text(variables)));
  }
  private byte[] spawnEntity(byte[] type, double x, double y, double z, byte[] dimension) {
    String id = host.spawnEntity(text(type), Map.of("x", x, "y", y, "z", z, "dimension", text(dimension))).get("id");
    if (id == null) throw new IllegalStateException("Entity host returned no id");
    return utf8(id);
  }
  private byte[][] entityIds(byte[] type) { return strings(host.entityIds(text(type))); }
  private byte[] entityState(byte[] id) { return utf8(host.entityState(text(id))); }
  private byte[] held(byte[] player, byte[] hand) { return utf8(host.held(text(player), text(hand))); }
  private int changeHeld(byte[] player, byte[] hand, double amount, boolean repair) {
    return host.changeHeld(text(player), text(hand), (int) amount, repair);
  }
  private void sendHud(byte[] player, byte[] frame) { host.sendHud(text(player), text(frame)); }
  private byte[][] equipment(byte[] slots) { return strings(host.equipment(text(slots))); }
  private byte[][] contentEvents() { return strings(host.contentEvents()); }
  private void setHostWatch(String type, boolean enabled) {
    if (type == null) host.watchContentEvents(enabled);
    else host.watchEntityEvents(type, enabled);
  }
  private void watchQueue(String type, boolean enabled) {
    if (closed && enabled) return;
    setHostWatch(type, enabled);
    if (!enabled) watchedQueues.remove(type);
    else if (closed) setHostWatch(type, false); // The host reentered close() while enabling.
    else watchedQueues.add(type);
  }
  private void watchContentEvents(boolean enabled) { watchQueue(null, enabled); }
  private byte[][] entityEvents(byte[] id) { return strings(host.entityEvents(text(id))); }
  private void watchEntityEvents(byte[] type, boolean enabled) { watchQueue(text(type), enabled); }
  private void entityEvent(byte[] id, byte[] event) { host.triggerEntityEvent(text(id), text(event)); }
  private byte[][] players() {
    List<? extends Player> players = host.players();
    byte[][] snapshots = new byte[players.size() * 2][];
    int i = 0;
    for (Player player : players) {
      snapshots[i++] = utf8(player.id());
      snapshots[i++] = utf8(player.name());
    }
    return snapshots;
  }
  private void playerMessage(byte[] id, byte[] message) { host.player(text(id)).sendMessage(text(message)); }
  private void playerCommand(byte[] id, byte[] command) { host.player(text(id)).runCommand(text(command)); }
}
