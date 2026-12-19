import type * as vscode from "vscode";
import { join } from "node:path";
import { existsSync } from "node:fs";

/** Create a project using an installed SDK checkout selected by the developer. */
export async function createProject() {
  const sdk = await vscodeWindow().showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    title: "选择 Rimeweave SDK 目录",
  });
  if (!sdk?.[0]) return;
  const cli = join(sdk[0].fsPath, "lib", "cli.mts");
  if (!existsSync(cli)) {
    await vscodeWindow().showErrorMessage("该目录中找不到 Rimeweave SDK");
    return;
  }
  const parent = await vscodeWindow().showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    title: "选择新项目的父目录",
  });
  if (!parent?.[0]) return;
  const name = await vscodeWindow().showInputBox({
    title: "输入新项目目录名称",
    validateInput: (s) => (!s || /[\\/:*?\"<>|]/.test(s) ? "请输入有效的目录名" : undefined),
  });
  if (!name) return;
  let id: string | undefined;
  if (
    !/^[a-z][a-z0-9_]{1,63}$/.test(
      name
        .replace(/([a-z])([A-Z])/g, "$1_$2")
        .toLowerCase()
        .replace(/[- ]+/g, "_"),
    )
  ) {
    id = await vscodeWindow().showInputBox({
      title: "输入模组 ID",
      validateInput: (s) =>
        /^[a-z][a-z0-9_]{1,63}$/.test(s) ? undefined : "使用 2–64 位小写字母、数字或下划线",
    });
    if (!id) return;
  }
  const format = await vscodeWindow().showQuickPick(["TypeScript", "Markdown · 自然语言玩法"], {title:"选择项目源码格式"});
  if (!format) return;
  const args = [cli, "create", join(parent[0].fsPath, name), ...(id ? ["--id", id] : []), ...(format.startsWith("Markdown") ? ["--design"] : [])];
  const mod = await import("vscode");
  const task = new mod.Task(
    { type: "rimeweave", id: "create" },
    mod.TaskScope.Workspace,
    "创建项目",
    "Rimeweave",
    new mod.ProcessExecution("node", args),
  );
  await mod.tasks.executeTask(task);
}
function vscodeWindow(): typeof vscode.window {
  return require("vscode").window;
}
