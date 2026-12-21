import { build } from "esbuild";
import ts from "typescript";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve("simulator");
const entries = ["index", "three"].map((file) => join(root, file + ".mts"));
mkdirSync("dist", { recursive: true });
const stage = mkdtempSync(resolve("dist", "simulator-"));
try {
  await build({
    entryPoints: entries,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    bundle: true,
    external: ["three", "three/*"],
    outdir: stage,
    outExtension: { ".js": ".mjs" },
  });
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    strict: true,
    declaration: true,
    emitDeclarationOnly: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
    rootDir: resolve("."),
    outDir: join(stage, "types"),
  };
  const program = ts.createProgram(entries, options);
  const result = program.emit();
  const errors = [...ts.getPreEmitDiagnostics(program), ...result.diagnostics].filter(
    (d) => d.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length)
    throw Error(
      ts.formatDiagnostics(errors, {
        getCanonicalFileName: (n) => n,
        getCurrentDirectory: () => process.cwd(),
        getNewLine: () => "\n",
      }),
    );
  // Public types reference game declarations; include types only, never the framework or its CLI.
  for (const file of program.getSourceFiles()) {
    const path = relative(process.cwd(), file.fileName);
    if (file.isDeclarationFile && /^(sdk|simulator)[\\/]/.test(path)) {
      const target = join(stage, "types", path);
      mkdirSync(join(target, ".."), { recursive: true });
      copyFileSync(file.fileName, target);
    }
  }
  const framework = JSON.parse(readFileSync("package.json", "utf8"));
  const entry = (file) => ({
    types: "./types/simulator/" + file + ".d.mts",
    default: "./" + file + ".mjs",
  });
  const manifest = {
    name: "@dec-development/rimeweave-simulator",
    version: "0.1.0",
    type: "module",
    description: "Deterministic voxel simulation and optional 3D adapters for Rimeweave",
    exports: { ".": entry("index"), "./three": entry("three") },
    peerDependencies: {
      three: framework.dependencies.three,
      "@types/three": framework.devDependencies["@types/three"],
    },
    peerDependenciesMeta: { three: { optional: true }, "@types/three": { optional: true } },
  };
  writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2));
  copyFileSync("simulator/README.md", join(stage, "README.md"));
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, "pack", stage, "--pack-destination", resolve("dist"), "--silent"],
    { stdio: "inherit" },
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
