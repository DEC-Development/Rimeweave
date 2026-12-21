import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { compile } from "../compiler/rules/compile.mts";
import { discoverDeclarations } from "../compiler/declarations.mts";
import { config } from "../project/config.mts";
import { withDesign, isDesign } from "../compiler/design/compile.mts";
import { check } from "../project/check.mts";
import { loadBackends, planBuild } from "./registry.mts";
import type { CompilerBackend, Files, MinecraftVersions } from "./backend.mts";

export interface BuildOptions {
  /** Override all selected targets, or individual target ranges. */
  minecraft?: string | MinecraftVersions;
  backends?: readonly CompilerBackend[];
  /** Also produce a single offline HTML catalog. Pass target "wiki" for just the catalog. */
  wiki?: boolean;
}

function archive(files: Files) {
  const entries = Object.fromEntries(
    Object.entries(files).map(([name, value]) => [
      name,
      typeof value === "string" ? strToU8(value) : value,
    ]),
  );
  return zipSync(entries, { level: 6, mtime: new Date(2000, 0, 1) });
}

export async function build(root: string, target?: string, typecheck = true, options: BuildOptions = {}) {
  const wikiOnly = target === "wiki";
  const c = config(root, wikiOnly ? undefined : target);
  // Resolve every task before type checking, design generation or native compilation.
  const tasks = wikiOnly ? [] : planBuild(c, await loadBackends(c, options.backends), options.minecraft);
  if (typecheck && !isDesign(c)) check(root);
  return withDesign(c, async c => {
    const start = performance.now();
    const declarations = await discoverDeclarations(c);
    const ir = c.mode === "runtime" ? undefined : await compile(c);
    const outputs = [];
    if (wikiOnly || options.wiki) {
      const { compileWiki } = await import("../wiki/compile.mts");
      const html = await compileWiki(c, declarations, ir);
      outputs.push({ path: join(root, "dist", `${c.id}-${c.version}-wiki.html`), bytes: strToU8(html) });
    }
    // Sequential tasks avoid racing shared project/native toolchain caches.
    // Nothing is published until all selected backends have succeeded.
    for (const task of tasks) {
      const project = { ...c, targets: [task.target] };
      const artifact = await task.backend.compile({
        config: project,
        target: task.target,
        minecraft: task.minecraft,
        cacheDirectory: join(root, ".rimeweave", "compilers", task.backend.id, task.minecraft),
        declarations,
        rules: ir,
      });
      if (!["jar", "mcaddon", "zip"].includes(artifact.extension) ||
          (artifact.classifier !== undefined && !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(artifact.classifier)))
        throw Error("Invalid artifact from backend: " + task.backend.id);
      const game = task.versioned ? "-mc" + task.minecraft : "";
      const classifier = artifact.classifier ? "-" + artifact.classifier : "";
      const path = join(root, "dist", `${c.id}-${c.version}${game}-${task.target}${classifier}.${artifact.extension}`);
      outputs.push({ path, bytes: archive(artifact.files) });
    }
    mkdirSync(join(root, "dist"), { recursive: true });
    for (const { path, bytes } of outputs) {
      const tmp = path + "." + process.pid + ".tmp";
      writeFileSync(tmp, bytes);
      renameSync(tmp, path);
      console.log("  " + path);
    }
    mkdirSync(join(root, ".rimeweave"), { recursive: true });
    if (ir) writeFileSync(join(root, ".rimeweave", "rules.json"), JSON.stringify(ir, null, 2));
    console.log("Built " + outputs.length + " in " + Math.round(performance.now() - start) + " ms");
    return outputs.map(o => o.path);
  });
}
