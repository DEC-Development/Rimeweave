import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { URI } from "vscode-uri";
import {
  createConnection,
  TextDocuments,
  TextDocumentSyncKind,
  CompletionItemKind,
  SymbolKind,
  DiagnosticSeverity,
  Range,
} from "vscode-languageserver/node.js";
import { TextDocument } from "vscode-languageserver-textdocument";
import { parseDesign, normalizeDesign, designEntry, type Issue } from "./project/design.mts";

function project(path: string) {
  let dir = dirname(path);
  while (dirname(dir) !== dir) {
    if (existsSync(join(dir, "rimeweave.json"))) return dir;
    dir = dirname(dir);
  }
}
function enabled(root: string) {
  try {
    return (
      JSON.parse(readFileSync(join(root, "rimeweave.json"), "utf8").replace(/^\uFEFF/, ""))
        .entry === designEntry
    );
  } catch {
    return false;
  }
}
function pathOf(uri: string) {
  const url = URI.parse(uri);
  return url.scheme === "file" ? url.fsPath : undefined;
}
const local = (root: string, path: string) => relative(root, path).replaceAll("\\", "/");
function belongs(uri: string) {
  const path = pathOf(uri);
  const root = path && project(path);
  return !!root && /^design\/.+\.md$/.test(local(root, path)) && enabled(root);
}
export function listen() {
  const connection = createConnection(process.stdin, process.stdout);
  const docs = new TextDocuments(TextDocument);
  const published = new Map<string, Set<string>>();
  const timers = new Map<string, NodeJS.Timeout>();
  function refresh(root: string) {
    const files = new Map<string, { uri: string; text: string }>();
    const prev = published.get(root) ?? new Set<string>();
    const current = new Set<string>();
    const hashes: Record<string, string> = {};
    const issues: Issue[] = [];
    function scan(dir: string) {
      if (!existsSync(dir)) return;
      for (const item of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, item.name);
        if (item.isDirectory()) scan(path);
        else if (item.isFile() && path.endsWith(".md"))
          files.set(local(root, path), {
            uri: URI.file(path).toString(),
            text: readFileSync(path, "utf8"),
          });
      }
    }
    if (enabled(root)) {
      scan(join(root, "design"));
      for (const doc of docs.all()) {
        const path = pathOf(doc.uri);
        if (!path) continue;
        const name = local(root, path);
        if (/^design\/.+\.md$/.test(name)) files.set(name, { uri: doc.uri, text: doc.getText() });
      }
    }
    for (const [file, { text }] of files) {
      hashes[file] = createHash("sha256").update(normalizeDesign(text)).digest("hex");
      issues.push(...parseDesign(file, text).issues);
    }
    try {
      const report = JSON.parse(
        readFileSync(join(root, ".rimeweave/design/diagnostics.json"), "utf8"),
      );
      if (
        Object.keys(report.sources).length === files.size &&
        [...files.keys()].every((k) => report.sources[k] === hashes[k])
      )
        issues.push(...report.issues);
    } catch {
      /* No matching compilation yet. */
    }
    for (const [file, { uri }] of files) {
      current.add(uri);
      const diagnostics = issues
        .filter((i) => i.file === file)
        .map((i) => ({
          range: Range.create(i.line - 1, i.column - 1, i.line - 1, i.end - 1),
          severity: DiagnosticSeverity.Error,
          source: "Rimeweave",
          code: i.code,
          message: i.message,
        }));
      void connection.sendDiagnostics({ uri, diagnostics });
    }
    for (const uri of prev)
      if (!current.has(uri)) void connection.sendDiagnostics({ uri, diagnostics: [] });
    published.set(root, current);
  }
  function schedule(uri: string) {
    const path = pathOf(uri);
    if (!path) return;
    const root = path.endsWith("rimeweave.json") ? dirname(path) : project(path);
    if (!root) return;
    clearTimeout(timers.get(root));
    timers.set(
      root,
      setTimeout(() => {
        timers.delete(root);
        try {
          refresh(root);
        } catch (e) {
          connection.console.error(String(e));
        }
      }, 100),
    );
  }
  connection.onInitialize(() => ({
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      documentSymbolProvider: true,
      completionProvider: { triggerCharacters: ["#"] },
      hoverProvider: true,
    },
  }));
  connection.onDidChangeWatchedFiles((e) => e.changes.forEach((c) => schedule(c.uri)));
  docs.onDidChangeContent(({ document }) => schedule(document.uri));
  docs.onDidClose(({ document }) => schedule(document.uri));
  connection.onDocumentSymbol(({ textDocument: { uri } }) => {
    const doc = docs.get(uri);
    if (!doc || !belongs(uri)) return [];
    return normalizeDesign(doc.getText())
      .split("\n")
      .flatMap((line, i) => {
        const match = /^(#{1,2})\s+(.+)/.exec(line);
        const range = Range.create(i, 0, i, line.length);
        return match
          ? [
              {
                name: match[2],
                kind: match[1] === "#" ? SymbolKind.File : SymbolKind.Module,
                range,
                selectionRange: range,
              },
            ]
          : [];
      });
  });
  connection.onCompletion(({ textDocument: { uri }, position }) => {
    const doc = docs.get(uri);
    if (!doc || !belongs(uri)) return [];
    const range = Range.create(position.line, 0, position.line, position.character);
    const prefix = doc.getText(range);
    const choices =
      position.line === 0
        ? ["# 玩法标题"]
        : [
            "## 规则名称",
            "每过 100 tick 向全服广播「风雪将至」。",
            "每次玩家进入服务器时，向全服广播「欢迎 {玩家名}！」。",
          ];
    return choices
      .filter((label) => label.startsWith(prefix))
      .map((label) => ({
        label,
        kind: CompletionItemKind.Text,
        textEdit: { range, newText: label },
      }));
  });
  connection.onHover(({ textDocument: { uri }, position }) => {
    if (!belongs(uri)) return null;
    const line = docs.get(uri)?.getText().split(/\r?\n/)[position.line];
    if (!line?.trim()) return null;
    return {
      contents: line.startsWith("##")
        ? "玩法章节 · 这一节的规则会一起参与增量编译。"
        : line.startsWith("#")
          ? "设计标题 · 每个文件一个。"
          : "一行一条需求。写清触发条件、对象、数值和结果。编译错误会定位到这一行。",
    };
  });
  docs.listen(connection);
  connection.listen();
}
