import { Sidebar } from "./sidebar.mts";
import { createProject } from "./create.mts";
import { buildBeforeDebug } from "./build-before-debug.mts";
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
  const activeTokens = new Set<string>();
  context.subscriptions.push(
    vscode.debug.onDidStartDebugSession((session) => {
      const token = session.configuration.env?.RIMEWEAVE_DEBUG_SESSION;
      if (typeof token === "string") activeTokens.add(token);
    }),
  );
  function cleanDebugBundle(cwd: string, token: string) {
    if (!/^[a-f0-9]{32}$/.test(token)) return;
    for (const prefix of ["entry", "preview"])
      rmSync(join(cwd, ".rimeweave", prefix + "-" + token + ".cjs"), { force: true });
  }
  context.subscriptions.push(
    vscode.debug.onDidTerminateDebugSession((session) => {
      const cwd = session.configuration.cwd,
        token = session.configuration.env?.RIMEWEAVE_DEBUG_SESSION;
      if (typeof cwd === "string" && typeof token === "string") {
        activeTokens.delete(token);
        cleanDebugBundle(cwd, token);
      }
    }),
  );
  const debugProvider: vscode.DebugConfigurationProvider = {
    resolveDebugConfigurationWithSubstitutedVariables(folder, config) {
      if (config.rimeweave !== true || config.__rimeweavePrepared === true) return config;
      if (!vscode.workspace.isTrusted) return undefined;
      const cwd = typeof config.cwd === "string" ? config.cwd : folder?.uri.fsPath;
      if (!cwd || !existsSync(join(cwd, "rimeweave.json"))) {
        void vscode.window.showErrorMessage("Rimeweave 调试需要有效的项目 cwd 和 rimeweave.json");
        return undefined;
      }
      const local = join(cwd, "node_modules", "@dec-development", "rimeweave", "lib", "cli.mts");
      const example = join(cwd, "..", "lib", "cli.mts");
      const cli = existsSync(local)
        ? local
        : folder && join(folder.uri.fsPath, "example") === cwd && existsSync(example)
          ? example
          : undefined;
      if (!cli) {
        void vscode.window.showErrorMessage("请先在项目中运行 npm install");
        return undefined;
      }
      const program = realpathSync(cli);
      const token = randomBytes(16).toString("hex");
      const env = { ...process.env, ...(config.env ?? {}), RIMEWEAVE_DEBUG_SESSION: token };
      const prep = spawnSync("node", [program, "prepare-debug"], { cwd, env, encoding: "utf8" });
      if (prep.status !== 0) {
        cleanDebugBundle(cwd, token);
        void vscode.window.showErrorMessage(
          "调试准备失败：" + (prep.stderr || prep.error?.message || "未知错误"),
        );
        return undefined;
      }
      // A cancelled launch has no termination event, so remove its bundle if no session starts.
      const timeout = setTimeout(() => {
        if (!activeTokens.has(token)) cleanDebugBundle(cwd, token);
      }, 30000);
      timeout.unref();
      return {
        ...config,
        __rimeweavePrepared: true,
        request: "launch",
        program,
        cwd,
        args: Array.isArray(config.args) ? config.args : ["preview"],
        env: { ...(config.env ?? {}), RIMEWEAVE_DEBUG_SESSION: token },
        sourceMaps: true,
        pauseForSourceMap: true,
        runtimeSourcemapPausePatterns: [join(cwd, ".rimeweave", "*.cjs").replaceAll("\\", "/")],
        outFiles: [join(cwd, ".rimeweave", "**", "*.cjs").replaceAll("\\", "/")],
        resolveSourceMapLocations: [cwd.replaceAll("\\", "/") + "/**"],
        skipFiles: config.skipFiles ?? ["<node_internals>/**"],
        console: config.console ?? "internalConsole",
      };
    },
  };
  context.subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider("node", debugProvider),
  );
  context.subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider("pwa-node", debugProvider),
  );
  const sidebar = new Sidebar(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider("rimeweave.sidebar", sidebar, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
  for (const [id] of commands)
    context.subscriptions.push(
      vscode.commands.registerCommand(
        "rimeweave." + id,
        async (selectedFile?: vscode.Uri, selectedTarget?: string, selectedLaunchName?: string) => {
          if (!vscode.workspace.isTrusted) return;
          if (id === "dashboard") return vscode.commands.executeCommand("rimeweave.sidebar.focus");
          if (id === "create") return createProject();
          const configs = await vscode.workspace.findFiles(
            "**/rimeweave.json",
            "**/{node_modules,dist,.rimeweave}/**",
          );
          if (!configs.length) return vscode.window.showWarningMessage("未找到 rimeweave.json");
          const file =
            selectedFile ??
            (configs.length === 1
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
          const local = join(
            cwd,
            "node_modules",
            "@dec-development",
            "rimeweave",
            "lib",
            "cli.mts",
          );
          const sdk = join(cwd, "..", "lib", "cli.mts");
          const cli =
            existsSync(local) || !folder || join(folder.uri.fsPath, "example") !== cwd
              ? local
              : sdk;
          if (!existsSync(cli))
            return vscode.window.showErrorMessage("请先在项目中运行 npm install");
          const program = realpathSync(cli);
          if (id === "debug") {
            if (folder && join(folder.uri.fsPath, ".") === join(cwd, ".")) {
              const configurations = vscode.workspace
                .getConfiguration("launch", folder.uri)
                .get<vscode.DebugConfiguration[]>("configurations", []);
              const configured = configurations.find(
                (item) =>
                  typeof item.name === "string" &&
                  (selectedLaunchName ? item.name === selectedLaunchName : item.rimeweave === true),
              );
              if (configured) {
                if (
                  configured.preLaunchTask !== "Rimeweave: 构建项目" &&
                  !(await buildBeforeDebug(folder, cwd, program))
                )
                  return;
                await vscode.debug.startDebugging(folder, configured.name);
                return;
              }
              if (selectedLaunchName) {
                void vscode.window.showErrorMessage("找不到启动配置：" + selectedLaunchName);
                return;
              }
            }
            if (selectedLaunchName) {
              void vscode.window.showErrorMessage("请将该项目目录加入工作区后选择启动配置。");
              return;
            }
            if (!(await buildBeforeDebug(folder, cwd, program))) return;
            await vscode.debug.startDebugging(folder, {
              name: "Rimeweave · 断点调试",
              type: "node",
              request: "launch",
              rimeweave: true,
              cwd,
              program,
              args: ["preview"],
            });
            return;
          }
          const args = [program, id];
          if (id === "watch" || id === "build") {
            const target =
              selectedTarget ??
              (await vscode.window.showQuickPick(
                ["按项目配置", "fabric", "neoforge", "bedrock", "netease"],
                { title: "选择构建目标" },
              ));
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
        },
      ),
    );
}
