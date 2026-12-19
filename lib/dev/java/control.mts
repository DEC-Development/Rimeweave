import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createConnection, createServer } from "node:net";
import { join, resolve } from "node:path";

type Target = "fabric" | "neoforge" | "forge";
type Descriptor = { version: 1; project: string; target: Target; port: number; token: string };
function file(root: string, target: Target) {
  return join(root, ".rimeweave", "java-debug", target, "control.json");
}
function read(root: string, target: Target): { value: Descriptor; raw: string } | undefined {
  if (!existsSync(file(root, target))) return;
  const raw = readFileSync(file(root, target), "utf8");
  const value = JSON.parse(raw) as Descriptor;
  if (
    value.version !== 1 ||
    value.project !== resolve(root) ||
    value.target !== target ||
    !Number.isInteger(value.port) ||
    value.port < 1 ||
    value.port > 65535 ||
    typeof value.token !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.token)
  )
    throw Error("Invalid Java control file");
  return { value, raw };
}
function removeIfSame(root: string, target: Target, raw: string) {
  try {
    if (readFileSync(file(root, target), "utf8") === raw) unlinkSync(file(root, target));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
function query(descriptor: Descriptor, action: "status" | "stop"): Promise<boolean> {
  return new Promise((ok, fail) => {
    const socket = createConnection({ host: "127.0.0.1", port: descriptor.port });
    let data = "",
      finished = false;
    const done = (error?: Error, value = false) => {
      if (finished) return;
      finished = true;
      socket.destroy();
      error ? fail(error) : ok(value);
    };
    socket.setTimeout(action === "stop" ? 20000 : 1000, () =>
      done(Error("Java control request timed out")),
    );
    socket.on("error", (error) => done(error));
    socket.on("connect", () =>
      socket.write(JSON.stringify({ token: descriptor.token, action }) + "\n"),
    );
    socket.on("data", (chunk) => {
      data += chunk.toString();
      if (data.length > 1024) return done(Error("Invalid control reply"));
      if (data.includes("\n")) {
        try {
          const result = JSON.parse(data.split("\n")[0]);
          done(undefined, result.ok === true);
        } catch {
          done(Error("Invalid control reply"));
        }
      }
    });
    socket.on("end", () => {
      if (!finished) done(Error("Control connection ended"));
    });
  });
}
/** Stops only a server whose token matches this project's own running control endpoint. */
export async function stopJavaDebug(root: string, target: Target): Promise<boolean> {
  const descriptor = read(root, target);
  if (!descriptor) return false;
  try {
    if (!(await query(descriptor.value, "stop")))
      throw Error("Java server refused the stop request");
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ECONNREFUSED" || code === "ECONNRESET") {
      removeIfSame(root, target, descriptor.raw);
      return false;
    }
    throw error;
  }
}

/** One exclusive control endpoint per project. No PID-based signalling is used. */
export async function createJavaControl(root: string, target: Target, stop: () => Promise<void>) {
  mkdirSync(join(root, ".rimeweave", "java-debug", target), { recursive: true });
  const token = randomBytes(32).toString("hex");
  const server = createServer((socket) => {
    let request = "",
      handled = false;
    socket.setTimeout(20000, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("data", (chunk) => {
      if (handled) return;
      request += chunk.toString();
      if (request.length > 1024) {
        handled = true;
        socket.destroy();
        return;
      }
      if (!request.includes("\n")) return;
      handled = true;
      let input: { token?: unknown; action?: unknown };
      try {
        input = JSON.parse(request.split("\n")[0]);
      } catch {
        socket.end('{"ok":false}\n');
        return;
      }
      if (
        typeof input.token !== "string" ||
        !/^[a-f0-9]{64}$/.test(input.token) ||
        !timingSafeEqual(Buffer.from(input.token, "hex"), Buffer.from(token, "hex"))
      ) {
        socket.end('{"ok":false}\n');
        return;
      }
      if (input.action === "status") {
        socket.end('{"ok":true}\n');
        return;
      }
      if (input.action !== "stop") {
        socket.end('{"ok":false}\n');
        return;
      }
      Promise.resolve()
        .then(stop)
        .then(
          () => socket.end('{"ok":true}\n'),
          () => socket.end('{"ok":false}\n'),
        );
    });
  });
  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => ok());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No control port");
  const raw = JSON.stringify({
    version: 1,
    project: resolve(root),
    target,
    port: address.port,
    token,
  } satisfies Descriptor);
  try {
    for (let attempts = 0; ; attempts++) {
      try {
        const fd = openSync(file(root, target), "wx", 0o600);
        try {
          writeFileSync(fd, raw);
        } finally {
          closeSync(fd);
        }
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempts > 1) throw error;
        const old = read(root, target);
        if (!old) continue;
        let live = false;
        try {
          live = await query(old.value, "status");
        } catch (e) {
          const code = (e as NodeJS.ErrnoException).code;
          if (code !== "ECONNREFUSED" && code !== "ECONNRESET") throw e;
        }
        if (live) throw Error("A Java debug server is already running for this project");
        removeIfSame(root, target, old.raw);
      }
    }
  } catch (error) {
    server.close();
    throw error;
  }
  let closing: Promise<void> | undefined;
  return {
    close: () =>
      (closing ??= (async () => {
        removeIfSame(root, target, raw);
        await new Promise<void>((ok, fail) =>
          server.close((error) => (error ? fail(error) : ok())),
        );
      })()),
  };
}
