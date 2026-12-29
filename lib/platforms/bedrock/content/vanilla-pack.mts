import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, parse, resolve } from "node:path";
import { compareVersions } from "../../../project/versions.mts";

// The Store installation may be on another drive, in a non-listable WindowsApps folder.
function storePack() {
  const result = spawnSync("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-Command",
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; (Get-AppxPackage -Name Microsoft.MinecraftUWP).InstallLocation",
  ], { encoding: "utf8", windowsHide: true, timeout: 10000 });
  const root = result.stdout?.trim();
  if (result.status !== 0 || !root) return;
  const dir = join(root, "data", "resource_packs", "vanilla");
  if (existsSync(join(dir, "blocks.json"))) return dir;
}

export function installedPack(project: string, version: string) {
  if (process.env.RIMEWEAVE_BEDROCK_PACK) return process.env.RIMEWEAVE_BEDROCK_PACK;
  if (process.platform !== "win32") return;
  const roots = new Set([
    join(parse(resolve(project)).root, "Program Files"),
    process.env.ProgramFiles,
  ]);
  const choices: { version: string; dir: string }[] = [];
  for (const root of roots) {
    if (!root || !existsSync(root)) continue;
    for (const name of readdirSync(root)) {
      const match = /^Minecraft(?:1_)?(\d+)_(\d+)$/.exec(name);
      if (!match) continue;
      const dir = join(root, name, "data", "resource_packs", "vanilla");
      if (existsSync(join(dir, "blocks.json")))
        choices.push({ version: "1." + match[1] + "." + match[2], dir });
    }
  }
  choices.sort((a, b) => compareVersions(a.version, b.version));
  return choices.find(c => compareVersions(c.version, version) >= 0)?.dir ?? storePack() ?? choices.at(-1)?.dir;
}

/** Base pack, then the vanilla overlays supported by the selected engine. */
export function vanillaLayers(base: string, version: string) {
  const parent = resolve(base, "..");
  const overlays = readdirSync(parent)
    .filter(name => /^vanilla_\d+\.\d+(?:\.\d+)?$/.test(name))
    .map(name => name.slice(8))
    .filter(v => compareVersions(v, version) <= 0)
    .sort(compareVersions);
  return [base, ...overlays.map(v => join(parent, "vanilla_" + v))];
}

/** Bedrock v1 directory archives store a fixed-size index followed by plain file data. */
export function* archiveEntries(file: string) {
  if (!existsSync(file)) return;
  const data = readFileSync(file);
  const invalid = () => Error("Invalid or unsupported Bedrock archive: " + file);
  if (data.length < 16 || data.toString("hex", 0, 8) !== "7d2725b1a0527026" || data.readUInt32LE(12) !== 1)
    throw invalid();
  const start = 16 + data.readUInt32LE(8) * 256;
  if (start > data.length) throw invalid();
  for (let entry = 16; entry < start; entry += 256) {
    const length = data[entry];
    const offset = start + data.readUInt32LE(entry + 248);
    const end = offset + data.readUInt32LE(entry + 252);
    if (length > 247 || end > data.length) throw invalid();
    const name = data.toString("utf8", entry + 1, entry + 1 + length);
    yield [name, data.subarray(offset, end)] as const;
  }
}

export function vanillaPlayer(pack: string, version: string) {
  const base = resolve(pack, "../../behavior_packs/vanilla");
  if (!existsSync(base)) return;
  for (const dir of vanillaLayers(base, version).reverse()) {
    const path = join(dir, "entities", "player.json");
    if (existsSync(path)) return readFileSync(path, "utf8");
    for (const [name, data] of archiveEntries(join(dir, "__brarchive", "entities.brarchive")))
      if (name === "player.json") return data.toString("utf8");
  }
}
