import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config, Files } from "./types.mts";
import type { Target } from "../sdk/index.mts";

// Resource paths are relative to the mod JAR or the behavior pack root.
export function resources(c: Config, target: Target, files: Files) {
  const java = target === "fabric" || target === "neoforge";
  const prefix = java ? "" : target === "bedrock" ? c.id + "_BP/" : "behavior_pack/";
  const used = new Set(Object.keys(files).map((key) => key.toLowerCase()));
  function visit(dir: string, path: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const src = join(dir, entry.name);
      const dest = path + entry.name;
      if (entry.name.includes("\\") || entry.isSymbolicLink())
        throw Error("Unsupported resource " + src);
      if (entry.isDirectory()) {
        visit(src, dest + "/");
        continue;
      }
      if (!entry.isFile()) throw Error("Unsupported resource " + src);
      if (used.has(dest.toLowerCase())) throw Error("Duplicate resource: " + dest);
      used.add(dest.toLowerCase());
      Object.defineProperty(files, dest, { value: readFileSync(src), enumerable: true });
    }
  }
  for (const group of java ? ["java", target] : ["behavior", target]) {
    const dir = join(c.root, "native", group);
    if (existsSync(dir)) visit(dir, prefix);
  }
}
