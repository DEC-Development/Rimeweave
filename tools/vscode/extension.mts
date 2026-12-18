import * as vscode from "vscode";
import { join } from "node:path";
import { existsSync, realpathSync } from "node:fs";

const commands = [
  ["debug", "断点调试规则", "debug-alt"],
  ["preview", "预览玩家动作", "play"],
  ["check", "检查项目", "check"],
  ["watch", "启动热编译", "flame"],
  ["build", "构建安装包", "package"],
  ["config", "编辑项目配置", "settings-gear"],
] as const;

export function activate(context: vscode.ExtensionContext) {
  const provider: vscode.TreeDataProvider<vscode.TreeItem> = {
    getTreeItem: (item) => item,
    getChildren: () =>
      commands.map(([id, title, icon]) => {
        const item = new vscode.TreeItem(title);
        item.iconPath = new vscode.ThemeIcon(icon);
        item.command = { command: "rimeweave." + id, title };
        return item;
      }),
  };
  context.subscriptions.push(vscode.window.registerTreeDataProvider("rimeweave", provider));
  for (const [id] of commands)
    context.subscriptions.push(
      vscode.commands.registerCommand("rimeweave." + id, async () => {
        if (!vscode.workspace.isTrusted) return;
        const configs = await vscode.workspace.findFiles(
          "**/rimeweave.json",
          "**/{node_modules,dist,.rimeweave}/**",
        );
        if (!configs.length) return vscode.window.showWarningMessage("未找到 rimeweave.json");
        const file =
          configs.length === 1
            ? configs[0]
            : (
                await vscode.window.showQuickPick(
                  configs.map((uri) => ({ label: vscode.workspace.asRelativePath(uri), uri })),
                )
              )?.uri;
        if (!file) return;
        if (id === "config") return vscode.window.showTextDocument(file);
        const folder = vscode.workspace.getWorkspaceFolder(file);
        const cwd = join(file.fsPath, "..");
        const local = join(cwd, "node_modules", "@dec-development", "rimeweave", "lib", "cli.mts");
        const sdk = join(cwd, "..", "lib", "cli.mts");
        const cli =
          existsSync(local) || !folder || join(folder.uri.fsPath, "example") !== cwd ? local : sdk;
        if (!existsSync(cli)) return vscode.window.showErrorMessage("请先在项目中运行 npm install");
        const program = realpathSync(cli);
        if (id === "debug")
          return vscode.debug.startDebugging(folder, {
            name: "Rimeweave · 规则预览",
            type: "node",
            request: "launch",
            program,
            cwd,
            args: ["preview"],
            sourceMaps: true,
            resolveSourceMapLocations: [cwd.replaceAll("\\", "/") + "/**"],
            skipFiles: ["<node_internals>/**"],
            console: "internalConsole",
          });
        const args = [program, id];
        if (id === "watch" || id === "build") {
          const target = await vscode.window.showQuickPick(
            ["按项目配置", "fabric", "neoforge", "bedrock", "netease"],
            { title: "选择构建目标" },
          );
          if (!target) return;
          if (target !== "按项目配置") args.push(target);
        }
        const task = new vscode.Task(
          { type: "rimeweave", id },
          folder ?? vscode.TaskScope.Workspace,
          id,
          "Rimeweave",
          new vscode.ProcessExecution("node", args, { cwd }),
          ["$tsc"],
        );
        task.isBackground = id === "watch";
        await vscode.tasks.executeTask(task);
      }),
    );
}
