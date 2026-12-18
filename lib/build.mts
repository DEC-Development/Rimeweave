import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { bedrockRuntime } from "./targets/bedrock-runtime.mts";
import { javaRuntime, bundleJavaRuntime } from "./targets/java-runtime.mts";
import { javaV8Runtime } from "./targets/java-v8-runtime.mts";
import { java } from "./targets/java.mts";
import { bedrock } from "./targets/bedrock.mts";
import { compile, config, check } from "./compiler.mts";
import { applyFabricEntities, fabricEntities } from "./targets/fabric-entities.mts";
import { applyNeoForgeEntities } from "./targets/neoforge-entities.mts";
import { loadEntities, bedrockEntities } from "./entities.mts";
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
  if (c.mode === "runtime") {
    const unavailable = c.targets.filter((t) => t === "netease");
    if (unavailable.length) throw Error("Runtime not yet available for: " + unavailable.join(", "));
  }
  const entities = await loadEntities(c);
  const generatedFabric =
    c.targets.includes("fabric") && entities.length ? fabricEntities(c, entities) : undefined;
  const ir = c.mode === "runtime" ? undefined : await compile(c);
  const dist = join(root, "dist");
  const outputs = await Promise.all(
    c.targets.map(async (t) => {
      const isJava = t === "fabric" || t === "neoforge";
      const files =
        c.mode === "runtime"
          ? isJava
            ? {
                ...java(c, { schema: 1, rules: [] }, t, true),
                ...(c.javaEngine === "v8"
                  ? javaV8Runtime(c, await bundleJavaRuntime(c))
                  : javaRuntime(c, await bundleJavaRuntime(c), t)),
              }
            : await bedrockRuntime(c)
          : isJava
            ? java(c, ir!, t)
            : bedrock(c, ir!, t);
      if (t === "bedrock" || t === "netease") bedrockEntities(c, entities, files, t);
      if (t === "fabric" && entities.length)
        applyFabricEntities(c, entities, files, generatedFabric);
      if (t === "neoforge") applyNeoForgeEntities(c, entities, files, c.mode === "runtime");
      resources(c, t, files);
      const ext = isJava ? "jar" : t === "bedrock" ? "mcaddon" : "zip";
      const platform = isJava && c.mode === "runtime" && c.javaEngine === "v8"
        ? `-v8-${process.platform}-${process.arch}` : "";
      const path = join(dist, c.id + "-" + c.version + "-" + t + platform + "." + ext);
      return { path, bytes: archive(files) };
    }),
  );
  mkdirSync(dist, { recursive: true });
  for (const { path, bytes } of outputs) {
    const tmp = path + "." + process.pid + ".tmp";
    writeFileSync(tmp, bytes);
    renameSync(tmp, path);
    console.log("  " + path);
  }
  mkdirSync(join(root, ".rimeweave"), { recursive: true });
  if (ir) writeFileSync(join(root, ".rimeweave", "rules.json"), JSON.stringify(ir, null, 2));
  console.log("Built " + outputs.length + " in " + Math.round(performance.now() - start) + " ms");
  return outputs.map((o) => o.path);
}
