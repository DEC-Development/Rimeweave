import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  openSync,
  readSync,
  closeSync,
  lstatSync,
  renameSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer } from "node:net";
import { unzipSync, strFromU8 } from "fflate";
import { createBedrockControl } from "./control.mts";
import type { Config } from "../../project/types.mts";

const WORLD = "RimeweaveDebug";

function hashFile(path: string) {
  const hash = createHash("sha256");
  const handle = openSync(path, "r");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    for (;;) {
      const length = readSync(handle, buffer, 0, buffer.length, null);
      if (!length) break;
      hash.update(buffer.subarray(0, length));
    }
  } finally {
    closeSync(handle);
  }
  return hash.digest("hex");
}

/** Create a project-owned dedicated server installation and install the built add-on. */
export function prepareBedrockDebug(
  c: Config,
  executable: string,
  port = 19144,
  artifactPath?: string,
) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid debug port");
  const levi = c.targets.includes("levilamina");
  if (levi && c.levilaminaRuntime === "node")
    throw Error("Select levilaminaRuntime: script-api for the Minecraft script debugger");
  const serverExecutable = resolve(executable);
  if (
    !(levi ? /^bedrock_server_mod\.exe$/i : /^(bedrock_server|bedrock_server.exe)$/i).test(
      basename(serverExecutable),
    ) ||
    !existsSync(serverExecutable)
  )
    throw Error("Expected an existing Bedrock Dedicated Server executable");
  const template = dirname(serverExecutable);
  const selectedHash = hashFile(serverExecutable);
  const debug = join(c.root, ".rimeweave", levi ? "levilamina-debug" : "bedrock-debug");
  // Each server release owns a separate test world. Upgrading does not alter
  // or delete the old world's files.
  const server = join(debug, "server-" + selectedHash.slice(0, 20));
  const relativeTemplate = relative(template, server);
  if (!relativeTemplate.startsWith("..") && !isAbsolute(relativeTemplate))
    throw Error("Server template must not contain the project debug directory");
  mkdirSync(server, { recursive: true });
  const marker = join(server, ".rimeweave-owner.json");
  if (!existsSync(marker)) {
    if (readdirSync(server).length)
      throw Error("Refusing to use a nonempty server directory without an ownership marker");
    // Only copy distributable server files, never source worlds or credentials.
    const files = [
      basename(serverExecutable),
      "bedrock_server_how_to.html",
      "valid_known_packs.json",
    ];
    // Allow native runtime dependencies from an official distribution without
    // copying arbitrary JSON, credentials, or the user's worlds.
    for (const item of readdirSync(template, { withFileTypes: true })) {
      if (item.isFile() && /(?:\.dll|\.dylib|\.so(?:\.\d+)*)$/i.test(item.name))
        files.push(item.name);
    }
    const directories = ["definitions", "treatments"];
    if (levi) {
      files.push("bedrock_runtime_data");
      for (const name of [
        "LeviLamina",
        "LegacyMoney",
        "LegacyRemoteCall",
        "legacy-script-engine-nodejs",
      ]) {
        const src = join(template, "plugins", name);
        if (!existsSync(join(src, "manifest.json")))
          throw Error("Missing LeviLamina development dependency: " + name);
        cpSync(src, join(server, "plugins", name), {
          recursive: true,
          filter: (path) => {
            const parts = relative(src, path).split(sep);
            return !parts.some((part) =>
              ["data", "config", "logs", "worlds"].includes(part.toLowerCase()),
            );
          },
        });
      }
    }
    for (const name of [...files, ...directories]) {
      const src = join(template, name),
        dest = join(server, name);
      if (existsSync(src))
        cpSync(src, dest, {
          recursive: true,
          force: false,
          errorOnExist: false,
          filter: (p) => !p.toLowerCase().includes(`${sep}worlds${sep}`),
        });
    }
    // The base game packs are needed by the server. Other add-ons belong to
    // the template installation and are not part of this project.
    for (const group of ["behavior_packs", "resource_packs"]) {
      const packs = join(template, group);
      if (!existsSync(packs)) continue;
      for (const item of readdirSync(packs, { withFileTypes: true })) {
        if (item.isDirectory() && /^vanilla(?:_|$)/i.test(item.name)) {
          cpSync(join(packs, item.name), join(server, group, item.name), {
            recursive: true,
            force: false,
          });
        }
      }
    }
    const copied = join(server, basename(serverExecutable));
    if (!existsSync(copied) || hashFile(copied) !== selectedHash)
      throw Error("Bedrock server copy does not match the selected executable");
    writeFileSync(
      marker,
      JSON.stringify({
        project: resolve(c.root),
        id: c.id,
        executable: basename(serverExecutable),
        sha256: selectedHash,
      }),
    );
  } else {
    const owner = JSON.parse(readFileSync(marker, "utf8"));
    if (owner.project !== resolve(c.root) || owner.id !== c.id)
      throw Error("Debug server belongs to a different project");
    const copied = join(server, basename(serverExecutable));
    if (
      (owner.executable && owner.executable !== basename(serverExecutable)) ||
      (owner.sha256 && owner.sha256 !== selectedHash) ||
      !existsSync(copied) ||
      hashFile(copied) !== selectedHash
    ) {
      throw Error("The project-owned Bedrock server copy does not match the selected executable");
    }
    if (!owner.sha256)
      writeFileSync(
        marker,
        JSON.stringify({ ...owner, executable: basename(serverExecutable), sha256: selectedHash }),
      );
  }
  // BDS resolves native script modules through its bundled server library packs.
  for (const name of ["server_library", "server_ui_library", "server_editor_library"]) {
    const src = join(template, "behavior_packs", name);
    const destination = join(server, "behavior_packs", name);
    if (existsSync(src) && !existsSync(destination)) cpSync(src, destination, { recursive: true });
  }
  const artifact =
    artifactPath ??
    join(c.root, "dist", `${c.id}-${c.version}-${levi ? "levilamina.zip" : "bedrock.mcaddon"}`);
  const outer = unzipSync(readFileSync(artifact));
  const archive = levi ? outer[c.id + ".mcaddon"] : readFileSync(artifact);
  if (!archive) throw Error("Missing LeviLamina companion Addon");
  if (levi) {
    const prefix = "plugins/" + c.id + "/";
    const runtime = JSON.parse(strFromU8(outer[prefix + "rimeweave-runtime.json"]));
    if (runtime.engine !== "script-api")
      throw Error("Project was not compiled for the Script API debugger");
    for (const [name, bytes] of Object.entries(outer)) {
      if (!name.startsWith(prefix) || name.endsWith("/")) continue;
      const rest = name.slice(prefix.length);
      if (
        rest.split("/").some((part) => !part || part === ".." || part === ".") ||
        rest.includes("\\")
      )
        throw Error("Unsafe LeviLamina plugin entry");
      const destination = join(server, prefix, ...rest.split("/"));
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, bytes);
    }
  }
  const entries = unzipSync(archive);
  const digest = createHash("sha256").update(archive).digest("hex").slice(0, 16);
  const bpPrefix = c.id + "_BP/",
    rpPrefix = c.id + "_RP/";
  function deploy(prefix: string, folder: string) {
    const manifest = entries[prefix + "manifest.json"];
    if (!manifest) return undefined;
    const data = JSON.parse(strFromU8(manifest));
    if (!data.header?.uuid || !Array.isArray(data.header.version))
      throw Error("Invalid behavior/resource pack manifest");
    const root = join(server, folder, `${c.id}_${digest}`);
    // Keep old generated packs for recovery, but remove duplicate UUID/version
    // candidates from the directories scanned by the server.
    const group = join(server, folder);
    if (existsSync(group))
      for (const name of readdirSync(group)) {
        if (!new RegExp(`^${c.id}_[a-f0-9]{16}$`).test(name) || name === `${c.id}_${digest}`)
          continue;
        const previous = join(group, name);
        const info = lstatSync(previous);
        if (!info.isDirectory() || info.isSymbolicLink())
          throw Error("Unsafe old development pack: " + previous);
        const manifestPath = join(previous, "manifest.json");
        if (!existsSync(manifestPath) || lstatSync(manifestPath).isSymbolicLink())
          throw Error("Cannot verify old development pack: " + previous);
        const old = JSON.parse(readFileSync(manifestPath, "utf8"));
        if (old.header?.uuid !== data.header.uuid)
          throw Error("Old development pack belongs to another project: " + previous);
        const retired = join(server, ".rimeweave-retired-packs", folder);
        mkdirSync(retired, { recursive: true });
        let destination = join(retired, name);
        for (let index = 1; existsSync(destination); index++)
          destination = join(retired, name + "-" + index);
        renameSync(previous, destination);
      }
    for (const [name, bytes] of Object.entries(entries)) {
      if (!name.startsWith(prefix) || name.endsWith("/")) continue;
      const rest = name.slice(prefix.length);
      if (rest.split("/").some((x) => !x || x === ".." || x === ".") || rest.includes("\\"))
        throw Error("Unsafe archive entry");
      const dest = resolve(root, ...rest.split("/"));
      if (!dest.startsWith(resolve(root) + sep)) throw Error("Unsafe archive entry");
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes);
      if (prefix === bpPrefix && rest.startsWith("scripts/")) {
        const local = join(debug, ...rest.split("/"));
        mkdirSync(dirname(local), { recursive: true });
        writeFileSync(local, bytes);
      }
    }
    return { pack_id: data.header.uuid, version: data.header.version };
  }
  const bp = deploy(bpPrefix, "behavior_packs");
  if (!bp) throw Error("Missing behavior pack in " + artifact);
  const manifest = JSON.parse(strFromU8(entries[bpPrefix + "manifest.json"]));
  const scriptPermissions = join(server, "config", "default");
  mkdirSync(scriptPermissions, { recursive: true });
  const permissionFile = join(scriptPermissions, "permissions.json");
  const permissions = existsSync(permissionFile)
    ? JSON.parse(readFileSync(permissionFile, "utf8"))
    : {};
  const requiredModules = (manifest.dependencies ?? [])
    .map((dependency: { module_name?: string }) => dependency.module_name)
    .filter((name: unknown) => typeof name === "string" && name.startsWith("@minecraft/"));
  writeFileSync(
    permissionFile,
    JSON.stringify(
      {
        ...permissions,
        allowed_modules: [...new Set([...(permissions.allowed_modules ?? []), ...requiredModules])],
      },
      null,
      2,
    ),
  );
  if (!existsSync(join(server, "allowlist.json")))
    writeFileSync(join(server, "allowlist.json"), "[]");
  const rp = deploy(rpPrefix, "resource_packs");
  const world = join(server, "worlds", WORLD);
  mkdirSync(world, { recursive: true });
  writeFileSync(join(world, "world_behavior_packs.json"), JSON.stringify([bp], null, 2));
  if (rp) writeFileSync(join(world, "world_resource_packs.json"), JSON.stringify([rp], null, 2));
  else writeFileSync(join(world, "world_resource_packs.json"), "[]");
  const properties = join(server, "server.properties");
  const current = existsSync(properties) ? readFileSync(properties, "utf8") : "";
  const updates: Record<string, string> = {
    "level-name": WORLD,
    "allow-cheats": "true",
    "allow-inbound-script-debugging": "true",
    "force-inbound-debug-port": String(port),
    "script-debugger-auto-attach": "listen",
    "script-debugger-auto-attach-timeout": "120",
  };
  if (levi) {
    updates["server-port"] = String(port === 19146 ? 19148 : 19146);
    updates["server-portv6"] = String(port === 19147 ? 19149 : 19147);
    updates["enable-lan-visibility"] = "false";
  }
  const lines = current
    .split(/\r?\n/)
    .filter((line) => !Object.keys(updates).some((key) => line.startsWith(key + "=")));
  for (const [key, value] of Object.entries(updates)) lines.push(`${key}=${value}`);
  writeFileSync(properties, lines.join("\n") + "\n");
  return { executable: join(server, basename(serverExecutable)), server, debug, port };
}

/** Runs until server exit. A VS Code background task can wait for the READY line. */
export async function runBedrockDebug(
  c: Config,
  executable: string,
  port = 19144,
  options: { startupTimeoutMs?: number; artifact?: string } = {},
) {
  const target = c.targets.includes("levilamina") ? "levilamina" : "bedrock";
  let child: ChildProcessWithoutNullStreams | undefined;
  let stopped: Promise<void> | undefined;
  const control = await createBedrockControl(
    c.root,
    async () => {
      if (!child || !stopped) throw Error("Bedrock server is still starting");
      if (child.exitCode === null && child.signalCode === null) child.stdin.write("stop\n");
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          stopped,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(Error("Server stop timed out")), 15000);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
    target,
  );
  try {
    const env = prepareBedrockDebug(c, executable, port, options.artifact);
    await new Promise<void>((resolvePromise, reject) => {
      const test = createServer();
      test.once("error", () => reject(Error(`Debug port ${port} is already in use`)));
      test.listen(port, "127.0.0.1", () => test.close(() => resolvePromise()));
    });
    await new Promise<void>((resolvePromise, reject) => {
      const proc = spawn(env.executable, [], {
        cwd: env.server,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
      child = proc;
      // A server may exit between a stop request and the write to its stdin.
      proc.stdin.on("error", () => {});
      stopped = new Promise<void>((resolveStopped) => {
        proc.once("exit", () => resolveStopped());
        proc.once("error", () => resolveStopped());
      });
      let done = false,
        ready = false,
        startupError: Error | undefined,
        attempt: NodeJS.Timeout | undefined;
      let startupLog = "";
      function markReady() {
        if (done || ready) return;
        ready = true;
        if (attempt) clearTimeout(attempt);
        console.log(
          target === "levilamina"
            ? "RIMEWEAVE_LEVILAMINA_DEBUG_READY"
            : "RIMEWEAVE_BEDROCK_DEBUG_READY",
        );
      }
      function logOutput(chunk: Buffer, stream: NodeJS.WriteStream) {
        stream.write(chunk);
        if (ready) return;
        startupLog = (startupLog + chunk.toString()).slice(-4096);
        // On Windows a second bind can succeed even while BDS is listening.
        if (/Debugger auto-attach (?:waiting|did not connect)/i.test(startupLog)) markReady();
      }
      proc.stdout.on("data", (chunk) => logOutput(chunk, process.stdout));
      proc.stderr.on("data", (chunk) => logOutput(chunk, process.stderr));
      proc.once("error", (error) => {
        done = true;
        if (attempt) clearTimeout(attempt);
        reject(error);
      });
      proc.once("exit", (code, signal) => {
        done = true;
        if (attempt) clearTimeout(attempt);
        if (startupError) reject(startupError);
        else if (code === 0 || signal) resolvePromise();
        else reject(Error(`Bedrock server exited: ${code}`));
      });
      const started = Date.now();
      function poll() {
        if (done || ready) return;
        if (Date.now() - started > (options.startupTimeoutMs ?? 120000)) {
          startupError = Error("Bedrock script debugger did not open port " + port);
          console.error(startupError.message + "; requesting a safe server shutdown");
          proc.stdin.write("stop\n");
          return;
        }
        const probe = createServer();
        probe.once("error", (error: NodeJS.ErrnoException) => {
          if (done) return;
          if (error.code !== "EADDRINUSE") {
            startupError = error;
            console.error("Debug port probe failed; requesting a safe server shutdown");
            proc.stdin.write("stop\n");
            return;
          }
          markReady();
        });
        probe.listen(port, "127.0.0.1", () =>
          probe.close(() => {
            if (!done) attempt = setTimeout(poll, 250);
          }),
        );
      }
      proc.once("spawn", poll);
      process.once("SIGINT", () => {
        proc.stdin.write("stop\n");
      });
      process.once("SIGTERM", () => {
        proc.stdin.write("stop\n");
      });
    });
  } finally {
    await control.close();
  }
}
