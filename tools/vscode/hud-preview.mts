import * as vscode from "vscode";
import { spawn } from "node:child_process";

export async function openHudPreview(
  context: vscode.ExtensionContext,
  program: string,
  cwd: string,
) {
  const child = spawn("node", [program, "hud-preview", "--port", "0"], {
    cwd,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "",
    stderr = "";
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(Error("HUD preview did not start"));
    }, 20000);
    const fail = (message: string) => {
      clearTimeout(timer);
      reject(Error(message));
    };
    child.stderr.on("data", (buffer) => (stderr += String(buffer).slice(0, 2000)));
    child.once("error", (error) => fail(error.message));
    child.once("exit", (code) => fail(stderr || "HUD preview exited: " + code));
    child.stdout.on("data", (buffer) => {
      stdout += String(buffer);
      const match = /RIMEWEAVE_HUD_PREVIEW (http:\/\/127\.0\.0\.1:(\d+))/.exec(stdout);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
  });
  const port = Number(new URL(url).port);
  const panel = vscode.window.createWebviewPanel(
    "rimeweave.hudPreview",
    "HUD Preview",
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      portMapping: [{ webviewPort: port, extensionHostPort: port }],
    },
  );
  panel.webview.html = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${url}; style-src 'unsafe-inline'"><style>body{margin:0;height:100vh}iframe{display:block;width:100%;height:100%;border:0}</style></head><body><iframe title="HUD live preview" src="${url}/" sandbox="allow-scripts allow-same-origin"></iframe></body></html>`;
  const close = () => {
    if (child.exitCode === null) child.kill();
  };
  panel.onDidDispose(close, undefined, context.subscriptions);
  context.subscriptions.push({ dispose: close });
  child.once("exit", () => {
    try {
      panel.webview.html = "<p>HUD preview process stopped.</p>";
    } catch {}
  });
}
