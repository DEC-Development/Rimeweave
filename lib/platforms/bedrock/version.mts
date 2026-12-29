import type { Config } from "../../project/types.mts";
import { compareVersions,versionParts } from "../../project/versions.mts";
export const bedrockReleases = ["1.21.50", "1.21.120", "1.26.32", "1.26.50", "1.26.70", "1.26.71"] as const;
export const bedrockVersion = (c: Config) => c.resolvedMinecraft ?? bedrockReleases[0];
export const bedrockEngine=(c:Config)=>versionParts(bedrockVersion(c));
export const nativeBlockEntities=(c:Config)=>compareVersions(bedrockVersion(c),"1.26.50")>=0;
// Hotfixes can change the target engine without introducing a new block schema.
export function bedrockBlockFormat(c: Config) {
  if (compareVersions(bedrockVersion(c), "1.26.70") >= 0)
    return { version: "1.26.70", miningTime: "base_time_to_destroy", minMaxCollision: true };
  return {
    version: nativeBlockEntities(c) ? "1.26.50" : undefined,
    miningTime: "seconds_to_destroy",
    minMaxCollision: false,
  };
}
/** Stable DDUI arrived before native block inventories. Keep the two gates independent. */
export function observableFormsVersion(c: Config) {
  const v = bedrockVersion(c);
  return compareVersions(v, "1.26.70") >= 0 ? "2.4.0"
    : compareVersions(v, "1.26.50") >= 0 ? "2.2.0"
    : compareVersions(v, "1.26.30") >= 0 ? "2.1.0" : undefined;
}
export function bedrockServerVersion(c: Config, observableForms = false, rendering = false) {
  if (compareVersions(bedrockVersion(c), "1.26.70") >= 0) return "2.12.0";
  if (nativeBlockEntities(c)) return "2.10.0";
  if (observableForms && observableFormsVersion(c)) return "2.8.0";
  if (rendering && compareVersions(bedrockVersion(c), "1.21.70") < 0)
    throw Error("Per-player rendering needs @minecraft/server 1.18+. Build with --minecraft 1.21.120 or newer.");
  return rendering ? "1.18.0" : "1.16.0";
}
