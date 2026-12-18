import type { Config } from "../../project/types.mts";
import type { Program } from "../../../sdk/index.mts";
import { build } from "esbuild";
import { mkdirSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { debugBundlePath } from "../../project/paths.mts";
import { projectSources } from "../source.mts";
const require = createRequire(import.meta.url);

export async function prepareRules(c: Config): Promise<string> {
  const filename = debugBundlePath(c, "entry");
  mkdirSync(resolve(c.root, ".rimeweave"), { recursive: true });
  await build({
    entryPoints: [c.entry],
    outfile: filename,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "es2022",
    sourcemap: "inline",
    logLevel: "silent",
    plugins: [projectSources(c)],
  });
  return filename;
}
export async function compile(c: Config): Promise<Program> {
  const filename = await prepareRules(c);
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
