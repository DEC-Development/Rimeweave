import { designEntry } from "./design.mts";
import type { Config } from "./types.mts";
import { readFileSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { versionRange } from "./versions.mts";
import type { Target } from "../../sdk/index.mts";

export const targets: Target[] = ["fabric", "neoforge", "forge", "bedrock", "netease", "levilamina"];
export const isJavaTarget = (target:Target):target is "fabric"|"neoforge"|"forge" => target==="fabric"||target==="neoforge"||target==="forge";
const isTarget = (value:unknown):value is Target => targets.some(target=>target===value);
const validId = (id: unknown) => typeof id === "string" && /^[a-z][a-z0-9_]{1,63}$/.test(id);
const validVersion = (version: unknown) =>
  typeof version === "string" &&
  /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(version) &&
  version.split(".").every(n => +n <= 65535);

export function config(root: string, requested?: string): Config {
  const c = JSON.parse(
    readFileSync(resolve(root, "rimeweave.json"), "utf8").replace(/^\uFEFF/, ""),
  );
  if (!validId(c.id))
    throw Error("Invalid id (2–64 lowercase letters, digits, underscores)");
  if (typeof c.name !== "string" || !c.name.trim() || /[\x00-\x1f\x7f]/.test(c.name))
    throw Error("Invalid name");
  if (!validVersion(c.version))
    throw Error("Expected version x.y.z (0–65535)");
  if (c.dependencies !== undefined) {
    if (!c.dependencies || typeof c.dependencies !== "object" || Array.isArray(c.dependencies))
      throw Error("dependencies must map project IDs to minimum versions");
    for (const [id, version] of Object.entries(c.dependencies)) {
      if (!validId(id)) throw Error("Invalid dependency id: " + id);
      if (id === c.id) throw Error("Project cannot depend on itself: " + id);
      if (!validVersion(version)) throw Error("Expected dependencies." + id + " version x.y.z (0–65535)");
    }
  }
  if (
    !Array.isArray(c.targets) ||
    !c.targets.length ||
    c.targets.some((t: unknown) => !isTarget(t))
  )
    throw Error("Invalid targets: " + targets.join(", "));
  if (requested && requested !== "all" && !isTarget(requested))
    throw Error("Unknown target: " + requested);
  if (c.mode !== undefined && c.mode !== "runtime" && c.mode !== "rules")
    throw Error("Invalid mode");
  if (c.levilaminaRuntime !== undefined && !["script-api", "node"].includes(c.levilaminaRuntime))
    throw Error("Invalid levilaminaRuntime: choose script-api or node");
  if (c.bedrockCreativePrefix !== undefined) {
    const prefix = c.bedrockCreativePrefix;
    if (!prefix || typeof prefix !== "object" || Array.isArray(prefix))
      throw Error("bedrockCreativePrefix must map Bedrock categories to slot counts");
    for (const [host, count] of Object.entries(prefix)) {
      if (!["construction", "equipment", "items", "nature"].includes(host) ||
          typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
        throw Error("Invalid bedrockCreativePrefix." + host);
    }
  }
  if (c.minecraft !== undefined) {
    if (!c.minecraft || typeof c.minecraft !== "object" || Array.isArray(c.minecraft))
      throw Error("minecraft must map targets to Minecraft version ranges");
    for (const [target, range] of Object.entries(c.minecraft)) {
      if (!isTarget(target) || typeof range !== "string") throw Error("Invalid minecraft target/range: " + target);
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
