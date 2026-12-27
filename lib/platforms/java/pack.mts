import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import type { Program } from "../../../sdk/index.mts";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, existsSync, writeFileSync, renameSync } from "node:fs";
import { join, delimiter } from "node:path";
import { lower } from "../../compiler/rules/commands.mts";

import { java1211 } from "./versions/1.21.1.mts";
const loaders = java1211.loaders;
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
function dependency(cache: string, url: string, digest: string) {
  const jar = join(cache, digest + ".jar");
  if (!existsSync(jar) || hash(readFileSync(jar)) !== digest) {
    console.log("Downloading " + url);
    const tmp = jar + "." + process.pid;
    execFileSync("curl", ["-q", "-fsSL", "--max-time", "90", "-o", tmp, url], { stdio: "inherit" });
    if (hash(readFileSync(tmp)) !== digest) throw Error("Loader checksum mismatch: " + url);
    renameSync(tmp, jar);
  }
  return jar;
}
function compileEntry(c: Config, target: keyof typeof loaders, runtime: boolean): Files {
  const [url, digest] = loaders[target];
  const pkg = "rimeweave.mod_" + c.id;
  const body =
    target === "fabric"
      ? "public final class Entry implements net.fabricmc.api.ModInitializer {\n    @Override public void onInitialize() {"
      : '@net.neoforged.fml.common.Mod("' +
        c.id +
        '")\npublic final class Entry {\n    public Entry() {';
  const source =
    "package " +
    pkg +
    ";\n" +
    body +
    '\n        System.getLogger("' +
    c.id +
    '").log(System.Logger.Level.INFO, "Rimeweave initialized: ' +
    c.id +
    '");\n' +
    (runtime
      ? `        try { Class.forName("${pkg}.Bootstrap").getMethod("register", String.class, String.class).invoke(null, "${target}", "${c.id}"); } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }\n`
      : "") +
    "    }\n}\n";
  const cache = join(c.root, ".rimeweave", "java");
  const dir = join(cache, hash(source + digest + JSON.stringify(java1211)).slice(0, 20));
  const path = pkg.replaceAll(".", "/") + "/Entry.class";
  const file = join(dir, path);
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    const jars = [dependency(cache, url, digest)];
    if (target === "neoforge")
      jars.push(
        dependency(
          cache,
          "https://maven.neoforged.net/releases/net/neoforged/mergetool/2.0.0/mergetool-2.0.0-api.jar",
          "0260881294d8b218afe3d673f084d3745a55c28b35205d07d5e62d7f22202a00",
        ),
      );
    writeFileSync(join(dir, "Entry.java"), source);
    execFileSync(
      "javac",
      [
        "-proc:none",
        "--release",
        String(java1211.java),
        "-classpath",
        jars.join(delimiter),
        "-d",
        dir,
        join(dir, "Entry.java"),
      ],
      { stdio: "inherit" },
    );
  }
  return { [path]: readFileSync(file) };
}

export function java(c: Config, ir: Program, target: keyof typeof loaders | "forge", runtime = false) {
  const { id, name, version } = c;
  const projectDependencies = Object.entries(c.dependencies ?? {});
  const { files, timers } = lower(id, ir, target);
  const out:Files = target==="forge" || (runtime && target==="neoforge" && process.env.RIMEWEAVE_NEOFORGE_CLASSPATH_FILE) ? {} : compileEntry(c, target, runtime);
  if (target === "fabric") {
    out["fabric.mod.json"] = JSON.stringify(
      {
        schemaVersion: 1,
        id,
        name,
        version,
        environment: "*",
        entrypoints: { main: ["rimeweave.mod_" + id + ".Entry"] },
        depends: {
          ...Object.fromEntries(projectDependencies.map(([dep, min]) => [dep, ">=" + min])),
          minecraft: java1211.minecraft,
          java: ">=" + java1211.java,
          fabricloader: ">=" + java1211.fabric.loader,
          ...(runtime ? { "fabric-api": ">=" + java1211.fabric.api } : {}),
        },
      },
      null,
      2,
    );
  } else {
    const loader=target==="forge"?java1211.forge:java1211.neoforge;
    out[target==="forge"?"META-INF/mods.toml":"META-INF/neoforge.mods.toml"] =
      [
        'modLoader="javafml"',
        'loaderVersion=' + JSON.stringify(loader.loaderRange),
        'license="All Rights Reserved"',
        "[[mods]]",
        'modId="' + id + '"',
        'version="' + version + '"',
        "displayName=" + JSON.stringify(name),
        ...[
          ["minecraft", "[" + java1211.minecraft + "]"],
          [target, loader.range],
          ...projectDependencies.map(([dep, min]) => [dep, "[" + min + ",)"]),
        ].flatMap(([dep, range]) => [
          "[[dependencies." + id + "]]",
          "modId=" + JSON.stringify(dep),
          target==="forge"?'mandatory=true':'type="required"',
          'versionRange="' + range + '"',
          'ordering="NONE"',
          'side="BOTH"',
        ]),
      ].join("\n") + "\n";
  }
  out["pack.mcmeta"] = JSON.stringify({ pack: { pack_format: java1211.packFormat, description: name } });
  const tick = timers.filter((t) => t.interval === 1).map((t) => t.fn);
  const scheduled = timers.filter((t) => t.interval > 1);
  if (tick.length) out["data/minecraft/tags/function/tick.json"] = JSON.stringify({ values: tick });
  if (scheduled.length) {
    out["data/minecraft/tags/function/load.json"] = JSON.stringify({ values: [id + ":load"] });
    files["load.mcfunction"] =
      scheduled
        .map((t) => "schedule function " + t.fn + " " + t.interval + "t replace")
        .join("\n") + "\n";
  }
  for (const [key, value] of Object.entries(files)) out["data/" + id + "/function/" + key] = value;
  return out;
}
