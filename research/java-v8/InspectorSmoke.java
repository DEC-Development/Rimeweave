import com.caoccao.javet.interop.*;
import java.util.concurrent.*;

/** Test an actual V8 breakpoint in a standalone JVM, without Minecraft. */
public final class InspectorSmoke {
  public static void main(String[] args) throws Exception {
    CountDownLatch paused = new CountDownLatch(1);
    CountDownLatch resumed = new CountDownLatch(1);
    try (V8Runtime runtime = V8Host.getV8Instance().createV8Runtime();
         V8Inspector inspector = runtime.createV8Inspector("rimeweave-smoke")) {
      inspector.addListeners(new IV8InspectorListener() {
        public void flushProtocolNotifications() {}
        public void receiveResponse(String message) { System.out.println("response " + message); }
        public void receiveNotification(String message) {
          if (message.contains("\"method\":\"Debugger.paused\"")) paused.countDown();
          if (message.contains("\"method\":\"Debugger.resumed\"")) resumed.countDown();
        }
        public void runIfWaitingForDebugger(int id) {}
        public void sendRequest(String message) {}
      });
      inspector.sendRequest("{\"id\":1,\"method\":\"Debugger.enable\"}");
      inspector.sendRequest("{\"id\":2,\"method\":\"Debugger.setBreakpointByUrl\",\"params\":{\"lineNumber\":1,\"url\":\"test.js\"}}");
      final Throwable[] failure = new Throwable[1];
      Thread execution = new Thread(() -> {
        try { runtime.getExecutor("const x = 1;\nconst y = x + 2;\nconst z = y + 3;").setResourceName("test.js").executeVoid(); }
        catch (Throwable e) { failure[0] = e; }
      });
      execution.setDaemon(true);
      execution.start();
      if (!paused.await(10,TimeUnit.SECONDS)) throw new AssertionError("V8 breakpoint was not hit");
      System.out.println("BREAKPOINT HIT");
      inspector.sendRequest("{\"id\":3,\"method\":\"Debugger.resume\"}");
      execution.join(10000);
      if (execution.isAlive() || !resumed.await(1,TimeUnit.SECONDS) || failure[0] != null) throw new AssertionError("failed to resume", failure[0]);
      System.out.println("PASS");
    }
  }
}
