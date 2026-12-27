import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import type { Program } from "../../../sdk/index.mts";
import { createHash } from "node:crypto";
import { lower } from "../../compiler/rules/commands.mts";
import { bedrockEngine,bedrockServerVersion } from "./version.mts";

export function uuid(key: string) {
  const bytes = createHash("sha1")
    .update(Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex"))
    .update(key)
    .digest();
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  return bytes.toString("hex", 0, 16).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
}

export function behaviorPackDependencies(c: Config) {
  return Object.entries(c.dependencies ?? {}).map(([id, version]) => ({
    uuid: uuid(`rimeweave:bedrock:${id}:header`),
    version: version.split(".").map(Number),
  }));
}

export function bedrock(c: Config, ir: Program, target: "bedrock" | "netease", scheduleRules=true) {
  const cn = target === "netease";
  const { files, timers, uses } = lower(c.id, ir, target);
  const version = c.version.split(".").map(Number);
  const part = (key: string) => ({
    uuid: uuid("rimeweave:" + target + ":" + c.id + ":" + key),
    version,
  });
  const manifest: {
    format_version: number;
    header: object;
    modules: object[];
    dependencies?: object[];
  } = {
    format_version: 2,
    header: {
      ...part("header"),
      name: c.name,
      description: c.name,
      min_engine_version: cn ? [1, 19, 50] : bedrockEngine(c),
    },
    modules: [{ ...part("data"), type: "data" }],
  };
  const out: Files = {};
  if (!cn) {
    manifest.modules.push({
      ...part("script"),
      type: "script",
      language: "javascript",
      entry: "scripts/main.js",
    });
    manifest.dependencies = [
      { module_name: "@minecraft/server", version: bedrockServerVersion(c) },
      ...behaviorPackDependencies(c),
    ];
    out["scripts/main.js"] = `import { system, world } from "@minecraft/server";

for (const {interval, fn} of ${JSON.stringify(scheduleRules?timers:[], null, 2)}) {
  system.runInterval(() => {
    world.getDimension("overworld").runCommand("function " + fn);
  }, interval);
}
`;
    if (uses.length) {
      const byItem = Object.fromEntries(uses.map(({ item, fn }) => [item, c.id + "/" + fn]));
      out["scripts/main.js"] += `
const useOnBlock = ${JSON.stringify(byItem)};
world.beforeEvents.playerInteractWithBlock.subscribe(event => {
  if (event.isFirstEvent === false) return;
  const player = event.player;
  const fn = useOnBlock[event.itemStack?.typeId];
  if (fn) system.run(() => player.runCommand("function " + fn));
});
`;
    }
  }
  out["manifest.json"] = JSON.stringify(manifest, null, 2);
  for (const [key, value] of Object.entries(files)) out["functions/" + c.id + "/" + key] = value;
  const folder = cn ? "behavior_pack/" : c.id + "_BP/";
  return Object.fromEntries(Object.entries(out).map(([key, v]) => [folder + key, v]));
}
