import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { builtinBackends } from "../lib/build/backends.mts";
import { planBuild, registerBackends } from "../lib/build/registry.mts";
import { config } from "../lib/project/config.mts";
import { compareVersions, versionRange } from "../lib/project/versions.mts";
import type { CompilerBackend, Config } from "@dec-development/rimeweave/compiler";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "rime-backends-"));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/main.mts"), "export const example = 1;\n");
  const c = { id: "matrix_demo", name: "Matrix", version: "0.1.0", entry: "src/main.mts", mode: "runtime", targets: ["fabric"] };
  writeFileSync(join(root, "rimeweave.json"), JSON.stringify(c));
  return { root, c };
}

const backend = (overrides: Partial<CompilerBackend> = {}): CompilerBackend => ({
  apiVersion: 1,
  id: "fixture-java",
  target: "fabric",
  versions: ["1.21.1", "1.21.4", "1.22"],
  defaultVersion: "1.21.1",
  replaces: ["fabric-1.21.1"],
  compile: ({ minecraft, target, config, declarations }) => ({
    extension: "jar",
    files: { "backend.json": JSON.stringify({ minecraft, target, targets: config.targets, id: config.id, entities: declarations.entities.length }) },
  }),
  ...overrides,
});

test("release ranges compare numerically and reject unsupported syntax", () => {
  assert.ok(compareVersions("1.21.10", "1.21.9") > 0);
  assert.equal(compareVersions("1.22", "1.22.0"), 0);
  for (const [range, yes, no] of [
    [">=1.21.1 <1.22", "1.21.10", "1.22"],
    [">1.21.1 <=1.21.4", "1.21.4", "1.21.1"],
    ["1.21.x", "1.21.4", "1.22"],
    ["1.x", "1.22", "2.0"],
    ["1.21.1", "1.21.1", "1.21.4"],
  ]) {
    assert.ok(versionRange(range)(yes), range);
    assert.ok(!versionRange(range)(no), range);
  }
  for (const range of ["", "^1.21.1", "1.021.1", ">=1.21 garbage", "1.21.1 || 1.22", "../1.21.1", "999999999999999999999.x"])
    assert.throws(() => versionRange(range), /range|release/);
});

test("registry requires explicit replacement and unambiguous normalized releases", () => {
  assert.throws(() => registerBackends(builtinBackends, [backend({ replaces: [] })]), /Ambiguous/);
  assert.throws(() => registerBackends(builtinBackends, [backend({ replaces: ["missing"] })]), /unknown/);
  assert.throws(() => registerBackends(builtinBackends, [backend({ replaces: ["bedrock-1.21.50"] })]), /different target/);
  assert.throws(() => registerBackends([], [backend({ replaces: [], versions: ["1.22", "1.22.0"], defaultVersion: "1.22" })]), /Duplicate backend release/);
  assert.throws(() => registerBackends([], [backend({ replaces: [], apiVersion: 2 as 1 })]), /API version/);
  assert.throws(() => registerBackends([], [backend({ replaces: [], id: "../unsafe" })]), /Invalid compiler/);
  const registry = registerBackends(builtinBackends, [backend()]);
  const c: Config = { root: ".", id: "demo", name: "Demo", version: "0.1.0", entry: "src/main.mts", targets: ["fabric", "neoforge"], minecraft: { fabric: "1.21.x" } };
  assert.deepEqual(planBuild(c, registry).map(t => [t.target, t.minecraft, t.versioned]), [
    ["fabric", "1.21.1", true], ["fabric", "1.21.4", true], ["neoforge", "1.21.1", false],
  ]);
  assert.deepEqual(planBuild(c, registry, { fabric: "1.22" }).map(t => t.minecraft), ["1.22", "1.21.1"]);
  assert.throws(() => planBuild(c, registry, "1.99.x"), /No supported fabric.*Available/);
});

test("multi-version builds isolate tasks and keep old outputs on later backend failure", async () => {
  const { root } = fixture();
  const seen: string[] = [];
  try {
    const custom = backend({ compile: context => {
      seen.push(context.cacheDirectory);
      return backend().compile(context);
    } });
    const options = { minecraft: ">=1.21.1 <1.22", backends: [custom] };
    const paths = await build(root, undefined, false, options);
    assert.deepEqual(paths.map(path => basename(path)), ["matrix_demo-0.1.0-mc1.21.1-fabric.jar", "matrix_demo-0.1.0-mc1.21.4-fabric.jar"]);
    assert.equal(new Set(seen).size, 2);
    assert.ok(seen.every(path => path.includes("fixture-java")));
    for (const [i, path] of paths.entries()) {
      const files = unzipSync(readFileSync(path));
      const metadata = JSON.parse(strFromU8(files["backend.json"]));
      assert.equal(metadata.minecraft, ["1.21.1", "1.21.4"][i]);
      assert.deepEqual(metadata.targets, ["fabric"]);
    }
    const before = paths.map(path => readFileSync(path));
    await assert.rejects(build(root, undefined, false, { ...options, backends: [backend({ compile: context => {
      if (context.minecraft === "1.21.4") throw Error("second task failed");
      return { extension: "jar", files: { changed: "should not be published" } };
    } })] }), /second task failed/);
    assert.deepEqual(paths.map(path => readFileSync(path)), before);
    assert.deepEqual(readdirSync(join(root, "dist")).sort(), paths.map(path => basename(path)).sort());
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("config-loaded ESM backends work through CLI and override config ranges", () => {
  const { root, c } = fixture();
  try {
    writeFileSync(join(root, "compiler.mjs"), `export default [{
      apiVersion: 1, id: 'external-fabric', target: 'fabric', versions: ['1.21.1','1.21.4'],
      defaultVersion: '1.21.1', replaces: ['fabric-1.21.1'],
      compile({minecraft}) {return {extension:'jar', files:{'version.txt':minecraft}};}
    }];`);
    writeFileSync(join(root, "rimeweave.json"), JSON.stringify({ ...c, minecraft: { fabric: "1.21.1" }, compilerModules: ["./compiler.mjs"] }));
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { noEmit: true }, include: ["src"] }));
    const result = spawnSync(process.execPath, [resolve("lib/cli.mts"), "build", "fabric", "-p", root, "--minecraft", "1.21.4"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const artifact = join(root, "dist/matrix_demo-0.1.0-mc1.21.4-fabric.jar");
    assert.equal(strFromU8(unzipSync(readFileSync(artifact))["version.txt"]), "1.21.4");
    assert.equal(existsSync(join(root, "dist/matrix_demo-0.1.0-mc1.21.1-fabric.jar")), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("unsupported versions fail before design generation or output creation", async () => {
  const { root, c } = fixture();
  try {
    writeFileSync(join(root, "rimeweave.json"), JSON.stringify({ ...c, entry: "design", minecraft: { fabric: "1.21.4" } }));
    await assert.rejects(build(root, undefined, false), /No supported fabric release matches 1.21.4/);
    assert.equal(existsSync(join(root, "dist")), false);
    assert.equal(existsSync(join(root, ".rimeweave")), false);
    writeFileSync(join(root, "rimeweave.json"), JSON.stringify({ ...c, minecraft: { fabric: "garbage" } }));
    assert.throws(() => config(root), /Invalid Minecraft version range/);
    writeFileSync(join(root, "rimeweave.json"), JSON.stringify({ ...c, minecraft: { typo: "*" } }));
    assert.throws(() => config(root), /Invalid minecraft target/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
