import { designEntry } from "./design.mts";
import type { Config } from "./types.mts";
import { readFileSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { versionRange } from "./versions.mts";

export const targets = ["fabric", "neoforge", "bedrock", "netease"];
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
  if (c.mode !== undefined && c.mode !== "runtime" && c.mode !== "rules")
    throw Error("Invalid mode");
  if (c.minecraft !== undefined) {
    if (!c.minecraft || typeof c.minecraft !== "object" || Array.isArray(c.minecraft))
      throw Error("minecraft must map targets to Minecraft version ranges");
    for (const [target, range] of Object.entries(c.minecraft)) {
      if (!targets.includes(target) || typeof range !== "string") throw Error("Invalid minecraft target/range: " + target);
      versionRange(range);
    }
  }
  if (c.compilerModules !== undefined && (!Array.isArray(c.compilerModules) || c.compilerModules.some((path: unknown) => typeof path !== "string" || !path.trim())))
    throw Error("compilerModules must be an array of module paths or package names");
  const entry = resolve(root, c.entry);
  const rel = relative(resolve(root, "src"), entry);
  if (c.entry === designEntry) {
    if (c.mode !== "runtime") throw Error("Markdown 设计仅支持 runtime 模式。");
  } else if (rel.startsWith("..") || isAbsolute(rel) || !/[.]m?ts$/.test(rel))
    throw Error("Entry must be a .mts or .ts file under src/");
  return {
    ...c,
    root,
    entry,
    targets: requested === "all" ? targets : requested ? [requested] : [...new Set(c.targets)],
  };
}
