package rimeweave.mod_mock;

import java.util.function.BiFunction;

/** Loader-free equivalent of the generated event registration boundary. */
public final class GameEvents {
    public static BiFunction<Object, String[], Boolean> handler;
    public static void register(BiFunction<Object, String[], Boolean> dispatch) {
        if (handler != null) throw new AssertionError("Duplicate registration for mock");
        handler = dispatch;
    }
}
