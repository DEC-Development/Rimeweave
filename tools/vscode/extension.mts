import { openDashboard } from "./dashboard.mts";
import { createProject } from "./create.mts";
import * as vscode from "vscode";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, rmSync } from "node:fs";

const commands = [
  ["dashboard", "打开开发工作台", "dashboard"],
  ["benchmark", "运行 QuickJS 基准测试", "graph"],
  ["create", "创建项目", "new-folder"],
  ["debug", "断点调试模拟运行", "debug-alt"],
  ["preview", "模拟运行", "play"],
  ["check", "检查项目", "check"],
  ["watch", "启动热编译", "flame"],
  ["build", "构建安装包", "package"],
  ["config", "编辑项目配置", "settings-gear"],
] as const;

export function activate(context: vscode.ExtensionContext) {
  function cleanDebugBundle(cwd:string, token:string) {
    if (!/^[a-f0-9]{32}$/.test(token)) return;
    for (const prefix of ["entry", "preview"]) rmSync(join(cwd,".rimeweave",prefix+"-"+token+".cjs"),{force:true});
  }
  context.subscriptions.push(vscode.debug.onDidTerminateDebugSession(session => {
    const cwd=session.configuration.cwd, token=session.configuration.env?.RIMEWEAVE_DEBUG_SESSION;
    if(typeof cwd==="string" && typeof token==="string")cleanDebugBundle(cwd,token);
  }));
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
  void vscode.workspace.findFiles("**/rimeweave.json", "**/{node_modules,dist,.rimeweave}/**", 1).then(files => { if(files.length && vscode.workspace.isTrusted) openDashboard(context); });
  for (const [id] of commands)
    context.subscriptions.push(
      vscode.commands.registerCommand("rimeweave." + id, async (selectedFile?: vscode.Uri, selectedTarget?: string) => {
        if (!vscode.workspace.isTrusted) return;
        if (id === "dashboard") return openDashboard(context);
        if (id === "create") return createProject();
        const configs = await vscode.workspace.findFiles(
          "**/rimeweave.json",
          "**/{node_modules,dist,.rimeweave}/**",
        );
        if (!configs.length) return vscode.window.showWarningMessage("未找到 rimeweave.json");
        const file =
          selectedFile ?? (configs.length === 1
            ? configs[0]
            : (
                await vscode.window.showQuickPick(
                  configs.map((uri) => ({ label: vscode.workspace.asRelativePath(uri), uri })),
                )
              )?.uri);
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
        if (id === "debug") {
          const session = randomBytes(16).toString("hex");
          const env = {...process.env,RIMEWEAVE_DEBUG_SESSION:session};
          const prep=spawnSync("node",[program,"prepare-debug"],{cwd,env,encoding:"utf8"});
          if(prep.status!==0) {cleanDebugBundle(cwd,session);return vscode.window.showErrorMessage("调试准备失败："+(prep.stderr||prep.error?.message||"未知错误"));}
          const started=await vscode.debug.startDebugging(folder, {
            name: "Rimeweave · 断点调试",
            type: "node",
            request: "launch",
            program,
            cwd,
            args: ["preview"],
            env: {RIMEWEAVE_DEBUG_SESSION:session},
            sourceMaps: true,
            pauseForSourceMap: true,
            runtimeSourcemapPausePatterns: [join(cwd, ".rimeweave", "*.cjs").replaceAll("\\", "/")],
            outFiles: [join(cwd, ".rimeweave", "**", "*.cjs").replaceAll("\\", "/")],
            resolveSourceMapLocations: [cwd.replaceAll("\\", "/") + "/**"],
            skipFiles: ["<node_internals>/**"],
            console: "internalConsole",
          });
          if(!started)cleanDebugBundle(cwd,session);
          return;
        }
        const args = [program, id];
        if (id === "watch" || id === "build") {
          const target = selectedTarget ?? await vscode.window.showQuickPick(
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
