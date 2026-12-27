import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import type { Files } from "../../../build/artifacts.mts";
import type { Config } from "../../../project/types.mts";
import { installedPack } from "../content/block-textures.mts";
import { bedrockVersion } from "../version.mts";

// Sixteen steps per doubling, plus exact ratios for integer-sized openings.
const levels = new Set(Array.from({ length: 129 }, (_, i) => 2 ** (i / 16 - 4)));
for (let a = 1; a <= 12; a++)
  for (let b = 1; b <= 12; b++)
    if (a / b >= 0.25 && a / b <= 4) levels.add(a / b);
export const scaleFactors = [...levels].sort((a, b) => a - b);

export function patchPlayerScale(c: Config, files: Files) {
  const path = `${c.id}_BP/entities/player.json`;
  let source = files[path];
  if (!source) {
    const pack = installedPack(c.root, bedrockVersion(c));
    if (!pack) throw Error("Player scaling requires a Bedrock installation or BP/entities/player.json");
    source = readFileSync(resolve(pack, "../../behavior_packs/vanilla/entities/player.json"), "utf8");
  }
  const { config, error } = ts.parseConfigFileTextToJson(path,
    typeof source === "string" ? source : new TextDecoder().decode(source));
  const player = config?.["minecraft:entity"];
  if (error || player?.description?.identifier !== "minecraft:player") throw Error(`Invalid ${path}`);
  const groups = player.component_groups ??= {};
  const events = player.events ??= {};
  const movement = player.components["minecraft:movement"];
  const scale = player.components["minecraft:scale"] ?? { value: 1 };
  if (typeof movement?.value !== "number" || typeof scale.value !== "number")
    throw Error(`Expected numeric player movement and scale in ${path}`);
  const names = scaleFactors.map((_, i) => `${c.id}:rw_scale_${i}`);
  for (const [i, factor] of scaleFactors.entries()) {
    const name = names[i];
    if (name in groups || name in events) throw Error(`Reserved player scale binding ${name}`);
    groups[name] = {
      "minecraft:scale": { ...scale, value: scale.value * factor },
      "minecraft:movement": { ...movement, value: movement.value * factor },
    };
    events[name] = {
      remove: { component_groups: names.filter(other => other !== name) },
      add: { component_groups: [name] },
    };
  }
  files[path] = JSON.stringify(config);
}
