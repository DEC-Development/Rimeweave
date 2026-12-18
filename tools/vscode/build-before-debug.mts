import * as vscode from "vscode";
import { randomBytes } from "node:crypto";

/** Run a normal VS Code task before a sidebar-initiated debug session. */
export async function buildBeforeDebug(
  folder: vscode.WorkspaceFolder | undefined,
  cwd: string,
  program: string,
): Promise<boolean> {
  const id = randomBytes(16).toString("hex");
  const task = new vscode.Task(
    { type: "rimeweave", id, cwd },
    folder ?? vscode.TaskScope.Workspace,
    "构建项目",
    "Rimeweave",
    new vscode.ProcessExecution("node", [program, "build"], { cwd }),
    ["$tsc"],
  );
  task.group = vscode.TaskGroup.Build;
  return new Promise<boolean>((resolve, reject) => {
    const listener = vscode.tasks.onDidEndTaskProcess((event) => {
      if (event.execution.task.definition.id !== id) return;
      listener.dispose();
      if (event.exitCode !== 0) {
        void vscode.window.showErrorMessage("构建未成功，调试未启动。请查看 VS Code 任务输出。");
      }
      resolve(event.exitCode === 0);
    });
    vscode.tasks.executeTask(task).then(undefined, (error: unknown) => {
      listener.dispose();
      reject(error);
    });
  });
}
