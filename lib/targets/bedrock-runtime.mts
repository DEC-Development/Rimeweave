import { createHash } from "node:crypto";
import { build } from "esbuild";
import { join } from "node:path";
import type { Config, Files } from "../types.mts";

// This module is injected only for Bedrock builds. Direct imports of
// @minecraft/server in the project remain external game-provided modules.
const adapter = `
import { world as nativeWorld, system as nativeSystem } from "@minecraft/server";
export const world = {
  sendMessage(text) { nativeWorld.sendMessage(text); },
  spawnEntity(typeId, location) {
    const {dimension, x, y, z} = location;
    if (!["overworld", "nether", "end"].includes(dimension)) throw new Error("Unsupported dimension: " + dimension);
    const value = nativeWorld.getDimension(dimension === "end" ? "the_end" : dimension).spawnEntity(typeId, {x, y, z});
    return { get id() { return value.id; }, get typeId() { return value.typeId; } };
  },
  getPlayers() {
    return nativeWorld.getAllPlayers().map(player => ({
      get id() { return player.id; },
      get name() { return player.name; },
      sendMessage(text) { player.sendMessage(text); },
      runCommand(command) { return player.runCommand(command); }
    }));
  }
};
export const system = {
  runInterval(callback, ticks) { return nativeSystem.runInterval(callback, ticks); },
  clearRun(handle) { nativeSystem.clearRun(handle); }
};
`;

function uuid(key: string) {
  const bytes = createHash("sha1")
    .update(Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex"))
    .update(key)
    .digest();
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  return bytes.toString("hex", 0, 16).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
}

/** Bundle a real JavaScript module executed by the Bedrock scripting engine. */
export async function bedrockRuntime(c: Config): Promise<Files> {
  const result = await build({
    entryPoints: [c.entry],
    outfile: join(c.root, ".rimeweave", "bedrock-debug", "scripts", "main.js"),
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2020",
    sourcemap: "linked",
    external: ["@minecraft/server"],
    logLevel: "silent",
    plugins: [
      {
        name: "rimeweave-bedrock-runtime",
        setup(builder) {
          builder.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "rimeweave-bedrock",
          }));
          builder.onLoad({ filter: /.*/, namespace: "rimeweave-bedrock" }, () => ({
            contents: adapter,
            loader: "js",
          }));
        },
      },
    ],
  });
  const version = c.version.split(".").map(Number);
  const part = (key: string) => ({ uuid: uuid("rimeweave:bedrock:" + c.id + ":" + key), version });
  const manifest = {
    format_version: 2,
    header: {
      ...part("header"),
      name: c.name,
      description: c.name,
      min_engine_version: [1, 21, 50],
    },
    modules: [
      { ...part("data"), type: "data" },
      { ...part("script"), type: "script", language: "javascript", entry: "scripts/main.js" },
    ],
    dependencies: [{ module_name: "@minecraft/server", version: "1.16.0" }],
  };
  const prefix = c.id + "_BP/";
  return {
    [prefix + "manifest.json"]: JSON.stringify(manifest, null, 2),
    [prefix + "scripts/main.js"]: result.outputFiles.find((f) => f.path.endsWith("main.js"))!.text,
    [prefix + "scripts/main.js.map"]: result.outputFiles.find((f) =>
      f.path.endsWith("main.js.map"),
    )!.text,
  };
}
