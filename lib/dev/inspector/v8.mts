import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
const { WebSocketServer, WebSocket } = createRequire(import.meta.url)("ws");

/** Local CDP adapter between one Java V8 host and one VS Code js-debug client. */
export async function startV8DebugBridge(options: { httpPort?: number } = {}) {
  if (
    options.httpPort !== undefined &&
    (!Number.isInteger(options.httpPort) || options.httpPort < 0 || options.httpPort > 65535)
  )
    throw Error("Invalid inspector port");
  let game: Socket | undefined;
  let client: any;
  let closed = false;
  const pending: string[] = [];
  const id = randomUUID();
  const tcp = createTcpServer((socket) => {
    if (game || closed) {
      socket.destroy();
      return;
    }
    game = socket;
    socket.on("error", () => {});
    const lines = createInterface({ input: socket });
    lines.on("error", () => {});
    lines.on("line", (line) => {
      if (client?.readyState === WebSocket.OPEN) client.send(line);
    });
    for (const message of pending.splice(0)) socket.write(message + "\n");
    socket.once("close", () => {
      game = undefined;
      if (client) client.close();
    });
  });
  tcp.on("error", () => {});
  await new Promise<void>((done, fail) => {
    tcp.once("error", fail);
    tcp.listen(0, "127.0.0.1", () => {
      tcp.removeListener("error", fail);
      done();
    });
  });
  const tcpPort = (tcp.address() as { port: number }).port;
  const http = createHttpServer((req, res) => {
    const port = (http.address() as { port: number }).port;
    if (req.url === "/json/version") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ Browser: "Rimeweave V8", "Protocol-Version": "1.3" }));
      return;
    }
    if (req.url === "/json" || req.url === "/json/list") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify([
          {
            id,
            type: "node",
            title: "Rimeweave V8",
            webSocketDebuggerUrl: `ws://127.0.0.1:${port}/${id}`,
          },
        ]),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocketServer({ server: http, path: "/" + id, maxPayload: 1024 * 1024 });
  wss.on("connection", (socket: any) => {
    if (client || closed) {
      socket.close();
      return;
    }
    client = socket;
    socket.on("error", () => {});
    socket.on("message", (data: Buffer) => {
      const message = data.toString();
      if (game) game.write(message + "\n");
      else if (pending.length < 1000) pending.push(message);
      else socket.close(1009, "Too many pending requests");
    });
    socket.once("close", () => {
      client = undefined;
      pending.length = 0;
      if (game) {
        game.write('{"id":2147483646,"method":"Debugger.resume"}\n');
        game.write('{"id":2147483647,"method":"Runtime.runIfWaitingForDebugger"}\n');
      }
    });
  });
  try {
    await new Promise<void>((done, fail) => {
      http.once("error", fail);
      http.listen(options.httpPort ?? 0, "127.0.0.1", () => {
        http.removeListener("error", fail);
        done();
      });
    });
  } catch (e) {
    tcp.close();
    throw e;
  }
  const httpPort = (http.address() as { port: number }).port;
  return {
    tcpPort,
    httpPort,
    webSocketUrl: `ws://127.0.0.1:${httpPort}/${id}`,
    async close() {
      if (closed) return;
      closed = true;
      if (game) {
        game.write('{"id":2147483646,"method":"Debugger.resume"}\n');
        game.write('{"id":2147483647,"method":"Runtime.runIfWaitingForDebugger"}\n');
      }
      if (client) client.close();
      await new Promise((done) => setTimeout(done, 50));
      game?.destroy();
      wss.close();
      http.close();
      tcp.close();
    },
  };
}
