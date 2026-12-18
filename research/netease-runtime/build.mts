import { build } from "esbuild";
import ts from "typescript";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const base = import.meta.dirname;
const output = await build({
  entryPoints: [join(base, "sample.mts")],
  bundle: true,
  write: false,
  format: "iife",
  target: "es2015",
  platform: "neutral",
});
const result = ts.transpileModule(output.outputFiles[0].text, {
  compilerOptions: { target: ts.ScriptTarget.ES5, module: ts.ModuleKind.None },
});
writeFileSync(join(base, "sample.generated.js"), result.outputText);
