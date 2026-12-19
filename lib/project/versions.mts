import type { Target } from "../../sdk/index.mts";

export type MinecraftVersions = Partial<Record<Target, string>>;
const release = /^(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/;

export function versionParts(version: string): number[] {
  if (!release.test(version)) throw Error("Expected Minecraft release x.y or x.y.z: " + version);
  const parts = version.split(".").map(Number);
  if (parts.some(n => !Number.isSafeInteger(n))) throw Error("Invalid Minecraft release: " + version);
  return [parts[0], parts[1], parts[2] ?? 0];
}

export function compareVersions(a: string, b: string): number {
  const left = versionParts(a), right = versionParts(b);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/** An intersection of release comparators, or a release/wildcard. No inferred ABI compatibility. */
export function versionRange(range: string): (version: string) => boolean {
  if (typeof range !== "string" || !range.trim()) throw Error("Empty Minecraft version range");
  if (range.trim() === "*") return () => true;
  const wildcard = range.trim().match(/^(0|[1-9]\d*)\.(?:(0|[1-9]\d*)\.)?[xX*]$/);
  if (wildcard) {
    versionParts(wildcard[1] + "." + (wildcard[2] ?? "0"));
    return version => {
      const parts = versionParts(version);
      return parts[0] === +wildcard[1] && (wildcard[2] === undefined || parts[1] === +wildcard[2]);
    };
  }
  const tests = range.trim().split(/\s+/).map(token => {
    const match = token.match(/^(>=|<=|>|<|=)?(\d+\.\d+(?:\.\d+)?)$/);
    if (!match) throw Error("Invalid Minecraft version range: " + range);
    versionParts(match[2]);
    return (version: string) => {
      const order = compareVersions(version, match[2]);
      switch (match[1]) {
        case ">=": return order >= 0;
        case "<=": return order <= 0;
        case ">": return order > 0;
        case "<": return order < 0;
        default: return order === 0;
      }
    };
  });
  return version => tests.every(test => test(version));
}
