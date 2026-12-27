import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

test("VS Code game object snippets expand to typed Rimeweave definitions", () => {
  const root = resolve("tools/vscode");
  const { contributes } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  const registrations: { language: string; path: string }[] = contributes.snippets;
  const entry = registrations.find((s) => s.language === "typescript");
  assert.ok(entry);
  assert.ok(registrations.some((s) => s.language === "typescriptreact" && s.path === entry.path));
  const snippets: Record<string, { prefix: string; body: string[] }> = JSON.parse(
    readFileSync(resolve(root, entry.path), "utf8"),
  );
  const source = ["item", "block", "entity"].map((kind) => {
    const snippet = Object.values(snippets).find((s) => s.prefix === `rw-${kind}`);
    assert.ok(snippet, kind);
    const values = [""];
    const code = snippet.body.join("\n").replace(/\$\{(\d+):([^}]+)\}|\$(\d+)/g,
      (_, index, value, mirror) => index ? (values[index] = value) : values[mirror],
    );
    assert.ok(code.includes(`export const ${values[1]} = ${kind}("${values[1]}", {`));
    assert.match(code, /\bname: ".+"/);
    if (kind === "block") {
      assert.match(code, /state: \{ power: \[0, 1, 2, 3\] \}/);
      assert.match(code, /computed: \{ lit: self => self\.state\.power > 0 \}/);
      assert.match(code, /render\(self\)[^}]*light: self\.state\.power \* 5/);
      assert.ok(code.includes(`when: self => self.computed.lit, texture: "textures/blocks/${values[1]}_lit"`));
      assert.match(code, /onInteract\(self\)[^}]*self\.state\.power = \(self\.state\.power \+ 1\) % 4/);
    }
    return code;
  }).join("\n");

  const path = resolve("test/snippet.mts");
  const options = {
    module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ES2022, strict: true,
    noEmit: true, skipLibCheck: true, allowImportingTsExtensions: true,
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile.bind(host);
  host.readFile = (file) => resolve(file) === path ? source : read(file);
  const program = ts.createProgram([path], options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program, program.getSourceFile(path));
  assert.equal(diagnostics.length, 0, ts.formatDiagnostics(diagnostics, host));
});
