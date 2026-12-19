import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import {
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
} from "vscode-jsonrpc/node.js";
import type { PublishDiagnosticsParams } from "vscode-languageserver/node.js";

test(
  "stdio Markdown LSP maps compiler reports, edits and unsaved document structure",
  { timeout: 30000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), "rw-lsp-"));
    const file = join(root, "design", "snow.md");
    const uri = pathToFileURL(file).href;
    const text = "# 雪\n## 提醒\n每隔几秒广播。";
    mkdirSync(join(root, "design"));
    mkdirSync(join(root, ".rimeweave", "design"), { recursive: true });
    writeFileSync(join(root, "rimeweave.json"), '{"entry":"design"}');
    writeFileSync(file, text);
    writeFileSync(
      join(root, ".rimeweave/design/diagnostics.json"),
      JSON.stringify({
        sources: { "design/snow.md": createHash("sha256").update(text).digest("hex") },
        issues: [
          {
            file: "design/snow.md",
            line: 3,
            column: 1,
            end: 8,
            code: "RW201",
            message: "请提供准确的时间间隔。",
          },
        ],
      }),
    );
    const child = spawn(process.execPath, ["lib/cli.mts", "lsp"], {
      stdio: ["pipe", "pipe", "inherit"],
    });
    const rpc = createMessageConnection(
      new StreamMessageReader(child.stdout),
      new StreamMessageWriter(child.stdin),
    );
    t.after(() => {
      rpc.dispose();
      child.kill();
      rmSync(root, { recursive: true, force: true });
    });
    function diagnostics() {
      return new Promise<PublishDiagnosticsParams["diagnostics"]>((resolve) => {
        const handle = rpc.onNotification(
          "textDocument/publishDiagnostics",
          (data: PublishDiagnosticsParams) => {
            if (data.uri === uri) {
              handle.dispose();
              resolve(data.diagnostics);
            }
          },
        );
      });
    }
    rpc.listen();
    await rpc.sendRequest("initialize", {
      processId: process.pid,
      rootUri: pathToFileURL(root).href,
      capabilities: {},
    });
    await rpc.sendNotification("initialized", {});
    const report = diagnostics();
    await rpc.sendNotification("textDocument/didOpen", {
      textDocument: { uri, languageId: "markdown", version: 1, text },
    });
    assert.equal((await report)[0].code, "RW201");
    const symbols = await rpc.sendRequest<unknown[]>("textDocument/documentSymbol", {
      textDocument: { uri },
    });
    assert.equal(symbols.length, 2);
    const pos = { textDocument: { uri }, position: { line: 1, character: 2 } };
    assert.ok(await rpc.sendRequest("textDocument/hover", pos));
    assert.ok((await rpc.sendRequest<unknown[]>("textDocument/completion", pos)).length);
    const next = diagnostics();
    await rpc.sendNotification("textDocument/didChange", {
      textDocument: { uri, version: 2 },
      contentChanges: [{ text: "# 雪\n## 提醒" }],
    });
    assert.deepEqual(
      (await next).map((d) => d.code),
      ["RW103"],
    );
    const cleared = diagnostics();
    await rpc.sendNotification("textDocument/didChange", {
      textDocument: { uri, version: 3 },
      contentChanges: [{ text: "# 雪\n## 提醒\n每 20 tick 广播。" }],
    });
    assert.deepEqual(await cleared, []);
    await rpc.sendRequest("shutdown");
    await rpc.sendNotification("exit");
  },
);
