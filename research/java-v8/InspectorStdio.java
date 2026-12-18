import com.caoccao.javet.interop.*;
import java.io.*;
import java.nio.charset.StandardCharsets;

/** Experimental CDP bridge over stdio, to be hosted in the Java game process. */
public final class InspectorStdio {
  public static void main(String[] args) throws Exception {
    try (V8Runtime runtime = V8Host.getV8Instance().createV8Runtime();
         V8Inspector inspector = runtime.createV8Inspector("rimeweave", true)) {
      inspector.addListeners(new IV8InspectorListener() {
        public void flushProtocolNotifications() {}
        public void receiveResponse(String message) { System.out.println(message); }
        public void receiveNotification(String message) { System.out.println(message); }
        public void runIfWaitingForDebugger(int id) {}
        public void sendRequest(String message) {}
      });
      Thread reader = new Thread(() -> {
        try (BufferedReader in = new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8))) {
          String line; while((line = in.readLine()) != null) inspector.sendRequest(line);
        } catch (Exception e) { e.printStackTrace(System.err); }
      });
      reader.setDaemon(true); reader.start();
      System.err.println("V8 inspector ready");
      inspector.waitForDebugger();
      runtime.getExecutor("const x = 1;\nconst y = x + 2;\nconst z = y + 3;").setResourceName("test.js").executeVoid();
      System.err.println("execution finished");
    }
  }
}
