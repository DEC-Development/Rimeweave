package dev.rimeweave;
import com.caoccao.javet.interop.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

/** Proof-of-concept debugger transport. Connects only to a local development process. */
public final class InspectorTcpBridge implements AutoCloseable {
  private final V8Inspector inspector;
  private final Socket socket;
  private final PrintWriter writer;
  public InspectorTcpBridge(V8Runtime runtime,int port) throws Exception {
    socket=new Socket();
    socket.connect(new InetSocketAddress(InetAddress.getLoopbackAddress(),port),5000);
    writer=new PrintWriter(new OutputStreamWriter(socket.getOutputStream(),StandardCharsets.UTF_8),true);
    inspector=runtime.createV8Inspector("rimeweave",true);
    inspector.addListeners(new IV8InspectorListener(){
      public void flushProtocolNotifications(){}
      public void receiveNotification(String s){ synchronized(writer){writer.println(s);} }
      public void receiveResponse(String s){ synchronized(writer){writer.println(s);} }
      public void runIfWaitingForDebugger(int id){}
      public void sendRequest(String s){}
    });
    Thread reader=new Thread(()->{
      try(BufferedReader in=new BufferedReader(new InputStreamReader(socket.getInputStream(),StandardCharsets.UTF_8))){String line;while((line=in.readLine())!=null)inspector.sendRequest(line);}
      catch(Exception e){if(!socket.isClosed())System.err.println("Debugger connection: "+e);}
    },"rimeweave-debugger");
    reader.setDaemon(true);reader.start();
  }
  public void waitForDebugger(){inspector.waitForDebugger();}
  public void close() throws Exception { socket.close();inspector.close(); }
}
