import { resolve } from "node:path";
import type { Config } from "./types.mts";

export const frameworkRoot = resolve(import.meta.dirname, "../..");
export const entityRuntimePath = resolve(frameworkRoot, "sdk/entity-runtime.mts");
export const eventRuntimePath = resolve(frameworkRoot, "sdk/event-runtime.mts");
export const particleRuntimePath = resolve(frameworkRoot, "sdk/particles.mts");
export const particleManagerRuntimePath = resolve(frameworkRoot, "sdk/particle-manager.mts");
export const contentRuntimePath = resolve(frameworkRoot, "sdk/content-runtime.mts");
export const gameRuntimePath = resolve(frameworkRoot, "sdk/game-runtime.mts");
export const gameTypesPath = resolve(frameworkRoot, "sdk/game.mts");

export function debugBundlePath(c: Config, prefix: string): string {
  const token = process.env.RIMEWEAVE_DEBUG_SESSION;
  if (token && !/^[a-f0-9]{32}$/.test(token)) throw Error("Invalid debug session");
  return resolve(c.root, ".rimeweave", prefix + "-" + (token ?? process.pid) + ".cjs");
}

export const hudRuntimePath=resolve(frameworkRoot,"sdk/ui/runtime.mts");

export const combatRuntimePath=resolve(frameworkRoot,"sdk/combat-runtime.mts");

export const statusRuntimePath=resolve(frameworkRoot,"sdk/status-runtime.mts");
