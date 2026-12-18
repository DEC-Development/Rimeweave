import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../project/types.mts";
import type { Files } from "./artifacts.mts";
import type { Target } from "../../sdk/index.mts";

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
  if (!java) {
    const dir = join(c.root, "native", "resource");
    if (existsSync(dir)) {
      const rp = JSON.parse(
        readFileSync(join(dir, "manifest.json"), "utf8").replace(/^\uFEFF/, ""),
      );
      const uuid = rp.header?.uuid;
      const version = rp.header?.version;
      if (
        typeof uuid !== "string" ||
        !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid) ||
        !Array.isArray(version) ||
        version.length !== 3 ||
        version.some((n: unknown) => !Number.isInteger(n) || (n as number) < 0)
      )
        throw Error("Invalid resource pack manifest header");
      const manifestKey = prefix + "manifest.json";
      const manifest = JSON.parse(String(files[manifestKey]));
      manifest.dependencies ??= [];
      if (
        manifest.dependencies.some(
          (d: { uuid?: string }) => d.uuid?.toLowerCase() === uuid.toLowerCase(),
        )
      )
        throw Error("Duplicate resource pack dependency");
      manifest.dependencies.push({ uuid, version });
      files[manifestKey] = JSON.stringify(manifest, null, 2);
      visit(dir, target === "bedrock" ? c.id + "_RP/" : "resource_pack/");
    }
  }
  for (const group of java ? ["java", target] : ["behavior", target]) {
    const dir = join(c.root, "native", group);
    if (existsSync(dir)) visit(dir, prefix);
  }
}
