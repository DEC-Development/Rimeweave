import { spawn } from "node:child_process";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  copyFileSync,
  cpSync,
  lstatSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, delimiter, basename } from "node:path";
import { unzipSync, strFromU8 } from "fflate";

export interface JavaGameLaunch {
  target: "fabric" | "neoforge" | "forge";
  minecraftRoot: string;
  versionId: string;
  projectRoot: string;
  modId: string;
  modJar: string;
  /** Fabric API jar, if the selected game profile requires it. */
  fabricApiJar?: string;
  debugPort: number;
  debugSource?: string;
  /** Optional world already created inside the isolated development directory. */
  world?: string;
  javaExecutable?: string;
}
/** Launches one installed local profile with an isolated data directory and a generated offline identity. */
export function launchJavaGame(options: JavaGameLaunch) {
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(options.modId)) throw Error("Invalid mod ID");
  if (
    !options.versionId ||
    basename(options.versionId) !== options.versionId ||
    options.versionId === "." ||
    options.versionId === ".." ||
    /[\\/:\0]/.test(options.versionId)
  )
    throw Error("Invalid version profile name");
  if (options.target !== "fabric" && options.target !== "neoforge" && options.target !== "forge")
    throw Error("Invalid target");
  if (
    options.world &&
    (basename(options.world) !== options.world ||
      options.world === ".." ||
      /[\\/:\0]/.test(options.world))
  )
    throw Error("Invalid world name");
  if (!Number.isInteger(options.debugPort) || options.debugPort < 1 || options.debugPort > 65535)
    throw Error("Invalid debug port");
  const mc = resolve(options.minecraftRoot),
    vd = join(mc, "versions", options.versionId);
  const seen = new Set<string>();
  function profile(id: string): any {
    if (!id || id === "." || id === ".." || /[\\/:\0]/.test(id) || seen.has(id))
      throw Error("Invalid inherited version profile: " + id);
    seen.add(id);
    const own = JSON.parse(
      readFileSync(join(mc, "versions", id, id + ".json"), "utf8").replace(/^\uFEFF/, ""),
    );
    if (!own.inheritsFrom) return { ...own, clientId: own.jar ?? id };
    const parent = profile(own.inheritsFrom);
    return {
      ...parent,
      ...own,
      clientId: own.jar ?? parent.clientId,
      libraries: [...parent.libraries, ...(own.libraries ?? [])],
      arguments: {
        game: [...(parent.arguments?.game ?? []), ...(own.arguments?.game ?? [])],
        jvm: [...(parent.arguments?.jvm ?? []), ...(own.arguments?.jvm ?? [])],
      },
    };
  }
  const meta = profile(options.versionId);
  if (
    typeof meta.mainClass !== "string" ||
    !Array.isArray(meta.libraries) ||
    !Array.isArray(meta.arguments?.game)
  )
    throw Error("Invalid launcher profile");
  const profileMatches =
    options.target === "fabric"
      ? meta.mainClass.includes("fabricmc")
      : meta.libraries.some((x: { name?: string }) =>
          x.name?.startsWith(
            options.target === "forge" ? "net.minecraftforge:forge:" : "net.neoforged:",
          ),
        );
  if (!profileMatches) throw Error("Installed profile does not match " + options.target);
  if (
    typeof meta.clientId !== "string" ||
    meta.clientId === "." ||
    meta.clientId === ".." ||
    /[\\/:\0]/.test(meta.clientId)
  )
    throw Error("Invalid client version name");
  const client = join(mc, "versions", meta.clientId, meta.clientId + ".jar");
  if (!existsSync(client)) throw Error("Missing profile client JAR: " + client);
  const jarEntries = unzipSync(readFileSync(client), { filter: (f) => f.name === "version.json" });
  if (!jarEntries["version.json"]) throw Error("Missing Minecraft version.json in client JAR");
  const actualVersion = JSON.parse(strFromU8(jarEntries["version.json"])).id;
  if (actualVersion !== "1.21.1")
    throw Error("Selected Minecraft " + actualVersion + "; this SDK currently targets 1.21.1");
  const project = realpathSync(resolve(options.projectRoot));
  function safeDir(parent: string, name: string) {
    const path = join(parent, name);
    if (existsSync(path)) {
      const info = lstatSync(path);
      if (info.isSymbolicLink() || !info.isDirectory())
        throw Error("Unsafe development directory: " + path);
    } else mkdirSync(path);
    return path;
  }
  const work = safeDir(project, ".rimeweave"),
    runs = safeDir(work, "run"),
    dir = safeDir(runs, options.target);
  const marker = join(dir, ".rimeweave-owned.json");
  if (existsSync(marker)) {
    const info = lstatSync(marker);
    if (info.isSymbolicLink() || !info.isFile()) throw Error("Unsafe ownership marker");
    const owner = JSON.parse(readFileSync(marker, "utf8"));
    if (owner.format !== 1 || owner.modId !== options.modId || owner.target !== options.target)
      throw Error("Development directory belongs to a different project");
  } else {
    if (readdirSync(dir).length)
      throw Error(
        "Refusing to use non-empty development directory without ownership marker: " + dir,
      );
    writeFileSync(
      marker,
      JSON.stringify({ format: 1, modId: options.modId, target: options.target }),
      { flag: "wx" },
    );
  }
  const mods = safeDir(dir, "mods");
  function safeFile(path: string) {
    // existsSync follows links and returns false for dangling symlinks; copying
    // to one would otherwise write to a destination outside this run directory.
    let info: ReturnType<typeof lstatSync>;
    try {
      info = lstatSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    if (info.isSymbolicLink() || !info.isFile()) throw Error("Unsafe development file: " + path);
  }
  function safeTree(path: string) {
    if (!existsSync(path)) return;
    const info = lstatSync(path);
    if (info.isSymbolicLink()) throw Error("Unsafe symlink: " + path);
    if (info.isDirectory()) for (const name of readdirSync(path)) safeTree(join(path, name));
  }
  safeTree(join(dir, "natives"));
  const native = safeDir(dir, "natives");
  const installedNatives = [
    join(vd, options.versionId + "-natives"),
    join(mc, "versions", meta.clientId, meta.clientId + "-natives"),
  ].find(existsSync);
  if (installedNatives) cpSync(installedNatives, native, { recursive: true });
  const modDestination = join(mods, options.modId + ".jar");
  safeFile(modDestination);
  copyFileSync(options.modJar, modDestination);
  if (options.target === "fabric") {
    if (!options.fabricApiJar || !existsSync(options.fabricApiJar))
      throw Error("Fabric API JAR is required");
    const apiDestination = join(mods, "fabric-api.jar");
    safeFile(apiDestination);
    copyFileSync(options.fabricApiJar, apiDestination);
  }
  const os =
    process.platform === "win32"
      ? "windows"
      : process.platform === "darwin"
        ? "osx"
        : process.platform === "linux"
          ? "linux"
          : "unknown";
  function allowed(rules: any[] | undefined) {
    let allow = !rules;
    for (const rule of rules ?? []) {
      const osRule = rule.os ?? {};
      if (rule.features && Object.values(rule.features).some(Boolean)) continue;
      if (osRule.name && osRule.name !== os) continue;
      if (
        osRule.arch &&
        !new RegExp(osRule.arch).test(process.arch === "x64" ? "x86_64" : process.arch)
      )
        continue;
      if (osRule.version) throw Error("Version-specific launcher rules are not supported");
      allow = rule.action === "allow";
    }
    return allow;
  }
  const selected = new Map<string, string>();
  for (const lib of meta.libraries) {
    if (!allowed(lib.rules)) continue;
    const parts = String(lib.name).split(":");
    const p =
      lib.downloads?.artifact?.path ??
      (parts.length >= 3
        ? parts[0].replaceAll(".", "/") +
          "/" +
          parts[1] +
          "/" +
          parts[2] +
          "/" +
          parts[1] +
          "-" +
          parts[2] +
          (parts[3] ? "-" + parts[3] : "") +
          ".jar"
        : undefined);
    if (!p) throw Error("Cannot resolve library " + lib.name);
    const file = join(mc, "libraries", p);
    if (!existsSync(file)) throw Error("Missing library " + file);
    selected.set(parts[0] + ":" + parts[1] + ":" + (parts[3] ?? ""), file);
    if (!installedNatives && lib.natives?.[os]) {
      const classifier = lib.natives[os].replace("${arch}", process.arch === "ia32" ? "32" : "64");
      const archive = lib.downloads?.classifiers?.[classifier]?.path;
      if (archive) {
        const entries = unzipSync(readFileSync(join(mc, "libraries", archive)));
        for (const [name, bytes] of Object.entries(entries)) {
          if (!/\.(dll|so|dylib)$/i.test(name)) continue;
          const destination = join(native, basename(name));
          safeFile(destination);
          writeFileSync(destination, bytes);
        }
      }
    }
  }
  const values: Record<string, string> = {
    auth_player_name: "RimeTest",
    version_name: options.versionId,
    game_directory: dir,
    assets_root: join(mc, "assets"),
    assets_index_name: String(meta.assetIndex.id),
    auth_uuid: "a81bd7b24c4c490a91cfa048da9e642f",
    auth_access_token: "0",
    clientid: "0",
    auth_xuid: "0",
    user_type: "legacy",
    version_type: "RimeweaveDev",
    library_directory: join(mc, "libraries"),
    classpath_separator: delimiter,
    classpath: [...selected.values(), client].join(delimiter),
    natives_directory: native,
    launcher_name: "rimeweave",
    launcher_version: "1",
  };
  function expand(argumentsList: any[]): string[] {
    return argumentsList
      .flatMap((arg) =>
        typeof arg === "string"
          ? [arg]
          : allowed(arg.rules)
            ? Array.isArray(arg.value)
              ? arg.value
              : [arg.value]
            : [],
      )
      .map((arg: string) =>
        arg.replace(/\$\{([^}]+)\}/g, (_, key: string) => {
          if (!(key in values)) throw Error("Unsupported game argument " + key);
          return values[key];
        }),
      );
  }
  const gameArgs = expand(meta.arguments.game);
  if (options.world) gameArgs.push("--quickPlaySingleplayer", options.world);
  const jvmArgs = expand(meta.arguments.jvm ?? []);
  if (
    !jvmArgs.includes("-cp") &&
    !jvmArgs.includes("-classpath") &&
    !jvmArgs.includes("--class-path")
  )
    jvmArgs.push("-cp", values.classpath);
  const args = [
    "-Xmx2G",
    `-Drimeweave.debug.modid=${options.modId}`,
    `-Drimeweave.debug.port=${options.debugPort}`,
    ...(options.debugSource ? [`-Drimeweave.debug.source=${options.debugSource}`] : []),
    `-Djava.library.path=${native}`,
    `-Djna.tmpdir=${native}`,
    `-Dorg.lwjgl.system.SharedLibraryExtractPath=${native}`,
    `-Dio.netty.native.workdir=${native}`,
    "-Dminecraft.launcher.brand=rimeweave",
    "-Dminecraft.launcher.version=1",
    ...jvmArgs,
    meta.mainClass,
    ...gameArgs,
  ];
  return {
    child: spawn(options.javaExecutable ?? "java", args, {
      cwd: dir,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }),
    gameDirectory: dir,
    minecraftVersion: actualVersion,
  };
}
