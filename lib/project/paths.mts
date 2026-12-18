import { resolve } from "node:path";
import type { Config } from "./types.mts";

export const frameworkRoot = resolve(import.meta.dirname, "../..");
export const entityRuntimePath = resolve(frameworkRoot, "sdk/entity-runtime.mts");

export function debugBundlePath(c: Config, prefix: string): string {
  const token = process.env.RIMEWEAVE_DEBUG_SESSION;
  if (token && !/^[a-f0-9]{32}$/.test(token)) throw Error("Invalid debug session");
  return resolve(c.root, ".rimeweave", prefix + "-" + (token ?? process.pid) + ".cjs");
}
