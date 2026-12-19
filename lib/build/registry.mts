import { createRequire } from "node:module";
import { isAbsolute, join, resolve } from "node:path";
import { statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { targets } from "../project/config.mts";
import { compareVersions, versionParts, versionRange } from "../project/versions.mts";
import { builtinBackends } from "./backends.mts";
import type { CompilerBackend, Config, MinecraftVersions, Target } from "./backend.mts";

export interface BuildTask {
  target: Target;
  minecraft: string;
  backend: CompilerBackend;
  versioned: boolean;
}

function validateBackend(backend: CompilerBackend) {
  if (!backend || backend.apiVersion !== 1 || typeof backend.id !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(backend.id) || !targets.includes(backend.target) ||
      typeof backend.compile !== "function" || !Array.isArray(backend.versions) || !backend.versions.length ||
      typeof backend.defaultVersion !== "string" || !backend.versions.includes(backend.defaultVersion) ||
      (backend.replaces !== undefined && (!Array.isArray(backend.replaces) || backend.replaces.some(id => typeof id !== "string"))))
    throw Error("Invalid compiler backend (expected API version 1): " + backend?.id);
  const versions = new Set<string>();
  for (const version of backend.versions) {
    if (typeof version !== "string") throw Error("Invalid backend release: " + backend.id);
    const key = versionParts(version).join(".");
    if (versions.has(key)) throw Error("Duplicate backend release: " + backend.id + " " + version);
    versions.add(key);
  }
}

/** Explicit replacements are applied before checking target/version ambiguity. */
export function registerBackends(initial: readonly CompilerBackend[], extensions: readonly CompilerBackend[] = []): CompilerBackend[] {
  const registered = new Map<string, CompilerBackend>();
  for (const backend of [...initial, ...extensions]) {
    validateBackend(backend);
    for (const id of backend.replaces ?? []) {
      const previous = registered.get(id);
      if (!previous) throw Error("Cannot replace unknown backend: " + id);
      if (previous.target !== backend.target) throw Error("Cannot replace a different target: " + id);
      registered.delete(id);
    }
    if (registered.has(backend.id)) throw Error("Duplicate backend id: " + backend.id);
    registered.set(backend.id, backend);
  }
  const releases = new Set<string>();
  for (const backend of registered.values()) for (const version of backend.versions) {
    const key = backend.target + ":" + versionParts(version).join(".");
    if (releases.has(key)) throw Error("Ambiguous compiler backends for " + backend.target + " " + version);
    releases.add(key);
  }
  return [...registered.values()];
}

export async function loadBackends(c: Config, extensions: readonly CompilerBackend[] = []): Promise<CompilerBackend[]> {
  const loaded: CompilerBackend[] = [];
  const require = createRequire(join(resolve(c.root), "rimeweave.json"));
  for (const specifier of c.compilerModules ?? []) {
    const path = specifier.startsWith(".") || isAbsolute(specifier)
      ? resolve(c.root, specifier) : require.resolve(specifier);
    const url = pathToFileURL(path);
    // Reload an edited entry module during watch builds.
    url.searchParams.set("mtime", String(statSync(path).mtimeMs));
    const value = (await import(url.href)).default;
    if (!Array.isArray(value)) throw Error("Compiler module must default-export a backend array: " + specifier);
    loaded.push(...value);
  }
  return registerBackends(builtinBackends, [...loaded, ...extensions]);
}

export function planBuild(c: Config, backends: readonly CompilerBackend[], override?: string | MinecraftVersions): BuildTask[] {
  if (typeof override === "string") versionRange(override);
  const tasks: BuildTask[] = [];
  for (const target of c.targets) {
    const available = backends.filter(backend => backend.target === target);
    const range = typeof override === "string" ? override : override?.[target] ?? c.minecraft?.[target];
    if (!available.length) throw Error("No compiler backend for " + target);
    let selected: { backend: CompilerBackend; minecraft: string }[];
    if (range === undefined) {
      // Preserve the first registered backend's default, never silently upgrade to the newest release.
      const backend = available[0];
      selected = [{ backend, minecraft: backend.defaultVersion }];
    } else {
      const matches = versionRange(range);
      selected = available.flatMap(backend => backend.versions.filter(matches).map(minecraft => ({ backend, minecraft })))
        .sort((a, b) => compareVersions(a.minecraft, b.minecraft));
      if (!selected.length) throw Error(`No supported ${target} release matches ${range}. Available: ${available.flatMap(b => b.versions).join(", ")}`);
    }
    for (const selection of selected) tasks.push({ target, ...selection, versioned: range !== undefined });
  }
  return tasks;
}
