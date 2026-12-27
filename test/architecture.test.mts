import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";

test("library dependencies respect architectural boundaries and have no runtime cycles", () => {
  const root = resolve("lib"),
    files: string[] = [];
  function visit(dir: string) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (item.isDirectory()) visit(join(dir, item.name));
      else if (item.name.endsWith(".mts")) files.push(join(dir, item.name));
    }
  }
  visit(root);
  const known = new Set(files),
    edges = new Map<string, string[]>();
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const layer = relative(root, file).split(/[\\/]/)[0],
      dependencies: string[] = [];
    for (const node of source.statements) {
      if (
        (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) ||
        !node.moduleSpecifier ||
        !ts.isStringLiteral(node.moduleSpecifier) ||
        !node.moduleSpecifier.text.startsWith(".")
      )
        continue;
      const target = resolve(dirname(file), node.moduleSpecifier.text);
      if (!target.startsWith(root)) continue;
      assert.ok(known.has(target), "Missing internal module: " + target);
      const path = relative(root, target).replaceAll("\\", "/");
      if (layer === "project") assert.ok(path.startsWith("project/"), "Project imports " + path);
      if (layer === "compiler")
        assert.ok(/^(project|compiler)\//.test(path), "Compiler imports " + path);
      if (layer === "platforms")
        assert.ok(
          /^(project|compiler|platforms)\//.test(path) || path === "build/artifacts.mts",
          "Platform imports orchestration: " + path,
        );
      if (layer === "build") assert.ok(!path.startsWith("dev/"), "Build imports " + path);
      const sourcePath = relative(root, file).split(/[\\/]/).join("/");
      if (sourcePath.startsWith("platforms/structures/") && path.startsWith("platforms/"))
        assert.ok(
          path.startsWith("platforms/structures/"),
          "Shared structures import backend: " + path,
        );
      if (sourcePath.startsWith("platforms/java/"))
        assert.ok(!path.startsWith("platforms/bedrock/"), sourcePath + " imports " + path);
      if (sourcePath.startsWith("platforms/bedrock/"))
        assert.ok(!path.startsWith("platforms/java/"), sourcePath + " imports " + path);
      const typeOnly = ts.isImportDeclaration(node)
        ? node.importClause?.isTypeOnly
        : node.isTypeOnly;
      if (!typeOnly) dependencies.push(target);
    }
    edges.set(file, dependencies);
  }
  const visited = new Set<string>(),
    stack = new Set<string>();
  function check(file: string) {
    assert.ok(!stack.has(file), "Circular runtime dependency: " + relative(root, file));
    if (visited.has(file)) return;
    stack.add(file);
    for (const target of edges.get(file) ?? []) check(target);
    stack.delete(file);
    visited.add(file);
  }
  files.forEach(check);
});
