import { createConnection, createServer, type Socket } from "node:net";
import { build } from "../../build/build.mts";
import { createJavaControl } from "./control.mts";
import { launchJavaGame } from "./launcher.mts";
import type { Config } from "../../project/types.mts";

export type JavaDevOptions = {
  minecraftRoot: string;
  versionId: string;
  fabricApiJar?: string;
  world?: string;
  javaExecutable?: string;
  inspectorPort?: number;
};
export async function runJavaDebug(
  c: Config,
  target: "fabric" | "neoforge" | "forge",
  options: JavaDevOptions,
) {
  if (c.mode !== "runtime") throw Error("Java game debugging requires runtime mode");
  return launchDebug(c, target, options);
}

async function launchDebug(
  c: Config,
  target: "fabric" | "neoforge" | "forge",
  options: JavaDevOptions,
) {
  const port = options.inspectorPort ?? 9229;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid debug port");
  const bridge = createDebugRelay();
  const control = await createJavaControl(c.root, target, bridge.close);
  try {
    await bridge.listen(port);
    const outputs = await build(c.root, target);
    if (outputs.length !== 1) throw Error("Select one Minecraft version for debugging");
    const [jar] = outputs;
    if (bridge.stopped()) throw Error("Java debug cancelled");
    const game = launchJavaGame({
      target,
      minecraftRoot: options.minecraftRoot,
      versionId: options.versionId,
      projectRoot: c.root,
      modId: c.id,
      modJar: jar,
      debugPort: 0,
      fabricApiJar: options.fabricApiJar,
      world: options.world,
      javaExecutable: options.javaExecutable,
    });
    game.child.stdout?.on("data", bridge.onOutput);
    // The ownership lock remains alive until the actual client exits. Detaching a
    // debugger never kills the client or permits a second client to reuse its world.
    let finalized = false;
    const finalize = async () => {
      if (finalized) return;
      finalized = true;
      await bridge.close();
      await control.close();
    };
    game.child.once("exit", () => void finalize());
    game.child.once("error", () => void finalize());
    return { ...game, jar, close: bridge.close };
  } catch (e) {
    await bridge.close();
    await control.close();
    throw e;
  }
}

// Forward the IDE connection to the JVM's ephemeral loopback port. Closing the
// relay detaches the debugger without terminating the Minecraft client.
export function createDebugRelay() {
  let client: Socket | undefined;
  let backend: Socket | undefined;
  let port: number | undefined;
  let stopped = false;
  let pending = "";
  function connect() {
    if (!client || !port || backend || stopped) return;
    const ide = client;
    const jvm = (backend = createConnection(port, "127.0.0.1"));
    jvm.on("error", () => ide.destroy());
    jvm.on("close", () => ide.destroy());
    ide.pipe(jvm).pipe(ide);
  }
  const server = createServer((socket) => {
    if (client || stopped) return void socket.destroy();
    client = socket;
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      backend?.destroy();
      backend = client = undefined;
    });
    connect();
  });
  return {
    listen: (publicPort: number) =>
      new Promise<number>((ok, fail) => {
        server.once("error", fail);
        server.listen(publicPort, "127.0.0.1", () => {
          const address = server.address();
          if (address && typeof address !== "string") ok(address.port);
          else fail(Error("No debugger port"));
        });
      }),
    onOutput(chunk: Buffer) {
      if (port || stopped) return;
      pending += chunk.toString();
      const match = pending.match(/Listening for transport dt_socket at address: (\d+)\r?\n/);
      pending = pending.slice(-128);
      if (match) {
        port = Number(match[1]);
        connect();
      }
    },
    stopped: () => stopped,
    async close() {
      stopped = true;
      client?.destroy();
      backend?.destroy();
      if (server.listening) await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
