import ts from "typescript";
import { lowerUiBranches } from "./ui/branches.mts";
import { lowerPlayerHuds } from "./ui/player-hud.mts";
import { readFileSync } from "node:fs";
import { dirname, relative, isAbsolute } from "node:path";
import type { Plugin } from "esbuild";
import type { Config } from "../project/types.mts";
import { transformCaptures } from "./particles/captures.mts";
import { stripPreviewFunctions } from "../project/preview-syntax.mts";

/** Apply SDK-specific source syntax before esbuild parses the file. */
export function projectSources(c: Config, mode?: "compile" | "runtime", inputs?: Set<string>): Plugin {
  return {
    name: "rimeweave-project-sources",
    setup(build) {
      build.onLoad({ filter: /\.[cm]?ts$/, namespace: "file" }, ({ path }) => {
        if (path.split(/[\\/]/).includes("node_modules")) return;
        inputs?.add(path);
        const source = readFileSync(path, "utf8");
        const stripped = lowerPlayerHuds(path, lowerUiBranches(path, stripPreviewFunctions(ts, path, source)));
        const rel = relative(c.root, path);
        const capture =
          mode &&
          !rel.startsWith("..") &&
          !isAbsolute(rel) &&
          source.includes("@dec-development/rimeweave/particles");
        if (mode && capture) {
          const transformed = ts.transpileModule(stripped, {
            fileName: path,
            compilerOptions: {
              module: ts.ModuleKind.ESNext,
              target: ts.ScriptTarget.ES2020,
              inlineSourceMap: true,
              inlineSources: true,
            },
            transformers: {
              before: [(context) => (file) => transformCaptures(context, file, mode)],
            },
          });
          return { contents: transformed.outputText, loader: "js", resolveDir: dirname(path) };
        }
        if (stripped !== source)
          return { contents: stripped, loader: "ts", resolveDir: dirname(path) };
      });
    },
  };
}
