import type { Config } from "./types.mts";
import type { Program } from "../sdk/index.mts";
import { build } from "esbuild";
import { readFileSync, mkdirSync, unlinkSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

export const targets = ["fabric", "neoforge", "bedrock", "netease"];
const require = createRequire(import.meta.url);
export function config(root: string, requested?: string): Config {
  const c = JSON.parse(
    readFileSync(resolve(root, "rimeweave.json"), "utf8").replace(/^\uFEFF/, ""),
  );
  if (typeof c.id !== "string" || !/^[a-z][a-z0-9_]{1,63}$/.test(c.id))
    throw Error("Invalid id (2–64 lowercase letters, digits, underscores)");
  if (typeof c.name !== "string" || !c.name.trim() || /[\x00-\x1f\x7f]/.test(c.name))
    throw Error("Invalid name");
  if (
    typeof c.version !== "string" ||
    !/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(c.version) ||
    c.version.split(".").some((n: string) => +n > 65535)
  )
    throw Error("Expected version x.y.z (0–65535)");
  if (
    !Array.isArray(c.targets) ||
    !c.targets.length ||
    c.targets.some((t: string) => !targets.includes(t))
  )
    throw Error("Invalid targets: " + targets.join(", "));
  if (requested && requested !== "all" && !targets.includes(requested))
    throw Error("Unknown target: " + requested);
  const entry = resolve(root, c.entry);
  const rel = relative(resolve(root, "src"), entry);
  if (rel.startsWith("..") || isAbsolute(rel) || !/[.]m?ts$/.test(rel))
    throw Error("Entry must be a .mts or .ts file under src/");
  return {
    ...c,
    root,
    entry,
    targets: requested === "all" ? targets : requested ? [requested] : [...new Set(c.targets)],
  };
}

export function check(root: string) {
  const r = spawnSync(
    process.execPath,
    [require.resolve("typescript/bin/tsc"), "-p", root, "--noEmit"],
    { stdio: "inherit" },
  );
  if (r.status !== 0) throw Error("Type check failed");
}

export async function compile(c: Config): Promise<Program> {
  const filename = resolve(c.root, ".rimeweave", "entry-" + process.pid + ".cjs");
  mkdirSync(resolve(c.root, ".rimeweave"), { recursive: true });
  await build({
    entryPoints: [c.entry],
    outfile: filename,
    bundle: true,
    platform: "node",
    format: "cjs",
    sourcemap: "inline",
    logLevel: "silent",
  });
  let ir: Program;
  try {
    ir = require(filename).default;
  } finally {
    delete require.cache[require.resolve(filename)];
    unlinkSync(filename);
  }
  if (ir?.schema !== 1 || !ir.rules?.length)
    throw Error("Expected export default defineMod(...) with at least one rule");
  return ir;
}
