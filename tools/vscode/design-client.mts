import * as vscode from "vscode";
import { LanguageClient, TransportKind } from "vscode-languageclient/node.js";

export function registerDesign(context: vscode.ExtensionContext) {
  const watcher = vscode.workspace.createFileSystemWatcher(
    "**/{design/**/*.md,.rimeweave/design/diagnostics.json,rimeweave.json}",
  );
  const client = new LanguageClient(
    "rimeweave-design",
    "Rimeweave Markdown",
    {
      module: context.asAbsolutePath("dist/design-server.cjs"),
      transport: TransportKind.stdio,
    },
    {
      documentSelector: [{ scheme: "file", pattern: "**/design/**/*.md" }],
      synchronize: { fileEvents: watcher },
    },
  );
  context.subscriptions.push(watcher, client);
  void client
    .start()
    .catch((e) => vscode.window.showErrorMessage("Rimeweave Markdown · " + e.message));
}
