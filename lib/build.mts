import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { java } from "./targets/java.mts";
import { bedrock } from "./targets/bedrock.mts";
import { compile, config, check } from "./compiler.mts";
import { resources } from "./resources.mts";
import type { Files } from "./types.mts";

function archive(files: Files) {
  const entries = Object.fromEntries(
    Object.entries(files).map(([name, value]) => [
      name,
      typeof value === "string" ? strToU8(value) : value,
    ]),
  );
  return zipSync(entries, { level: 6, mtime: new Date(2000, 0, 1) });
}

export async function build(root: string, target?: string, typecheck = true) {
  const start = performance.now();
  const c = config(root, target);
  if (typecheck) check(root);
  const ir = await compile(c);
  const dist = join(root, "dist");
  const outputs = c.targets.map((t) => {
    const isJava = t === "fabric" || t === "neoforge";
    const files = isJava ? java(c, ir, t) : bedrock(c, ir, t);
    resources(c, t, files);
    const ext = isJava ? "jar" : t === "bedrock" ? "mcaddon" : "zip";
    const path = join(dist, c.id + "-" + c.version + "-" + t + "." + ext);
    return { path, bytes: archive(files) };
  });
  mkdirSync(dist, { recursive: true });
  for (const { path, bytes } of outputs) {
    const tmp = path + "." + process.pid + ".tmp";
    writeFileSync(tmp, bytes);
    renameSync(tmp, path);
    console.log("  " + path);
  }
  mkdirSync(join(root, ".rimeweave"), { recursive: true });
  writeFileSync(join(root, ".rimeweave", "rules.json"), JSON.stringify(ir, null, 2));
  console.log("Built " + outputs.length + " in " + Math.round(performance.now() - start) + " ms");
  return outputs.map((o) => o.path);
}
