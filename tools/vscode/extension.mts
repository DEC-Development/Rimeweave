import { openHudPreview } from "./hud-preview.mts";
import { registerDesign } from "./design-client.mts";
import { pickAgent } from "./design.mts";
import { Sidebar } from "./sidebar.mts";
import { createProject } from "./create.mts";
import { buildBeforeDebug } from "./build-before-debug.mts";
import { resolveProjectCli } from "./project-cli.mts";
import * as vscode from "vscode";
import { join, dirname, sep } from "node:path";
import { existsSync, realpathSync, readdirSync } from "node:fs";

const commands = [
  ["generate", "重新生成玩法脚本", "refresh"],
  ["agent", "选择编译 Agent", "settings-gear"],
  ["dashboard", "打开开发工作台", "dashboard"],
  ["benchmark", "运行引擎基准测试", "graph"],
  ["create", "创建项目", "new-folder"],
  ["debug", "游戏调试", "debug-alt"],
  ["preview", "模拟运行", "play"],
  ["hud-preview", "HUD 预览", "preview"],
  ["check", "检查项目", "check"],
  ["watch", "启动热编译", "flame"],
  ["build", "构建安装包", "package"],
  ["config", "编辑项目配置", "settings-gear"],
] as const;

export function activate(context: vscode.ExtensionContext) {
  const settings = () => vscode.workspace.getConfiguration("rimeweave", vscode.workspace.workspaceFolders?.[0]?.uri);
  const remember = async (key: string, value: string) => {
    await settings().update(key, value, vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.WorkspaceFolder : vscode.ConfigurationTarget.Global);
    return value;
  };
  async function gameRoot(): Promise<string> {
    const root = settings().get<string>("javaRoot");
    if (root && existsSync(join(root, "versions"))) return root;
    const chosen = await vscode.window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,canSelectMany:false,title:"选择包含 versions 的 Minecraft 目录"});
    if (!chosen?.[0] || !existsSync(join(chosen[0].fsPath, "versions"))) throw Error("请选择包含 versions 的 Minecraft 目录");
    return remember("javaRoot", chosen[0].fsPath);
  }
  context.subscriptions.push(vscode.commands.registerCommand("rimeweave.javaRoot", gameRoot));
  for (const target of ["fabric", "neoforge", "forge"] as const) context.subscriptions.push(vscode.commands.registerCommand("rimeweave." + target + "Profile", async () => {
    const root = await gameRoot();
    const key = target + "Profile";
    const old = settings().get<string>(key);
    if (old && existsSync(join(root, "versions", old, old + ".json"))) return old;
    const profiles = readdirSync(join(root, "versions"), {withFileTypes:true}).filter(e => e.isDirectory() && existsSync(join(root,"versions",e.name,e.name+".json"))).map(e => e.name);
    const picked = await vscode.window.showQuickPick(profiles, {title:"选择已安装的 " + target + " 1.21.1 配置"});
    if (!picked) throw Error("未选择 Minecraft 配置");
    return remember(key,picked);
  }));
  context.subscriptions.push(vscode.commands.registerCommand("rimeweave.fabricApi", async () => {
    const old = settings().get<string>("fabricApi");
    if (old && existsSync(old)) return old;
    const selected = await vscode.window.showOpenDialog({canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{"Java archive":["jar"]},title:"选择 Fabric API 1.21.1 JAR"});
    if (!selected?.[0]) throw Error("未选择 Fabric API");
    return remember("fabricApi",selected[0].fsPath);
  }));
  context.subscriptions.push(vscode.commands.registerCommand("rimeweave.bedrockServer", async () => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    const settings = vscode.workspace.getConfiguration("rimeweave", folder?.uri);
    const existing = settings.get<string>("bedrockServer");
    if (existing && existsSync(existing)) return existing;
    const selected = await vscode.window.showOpenDialog({canSelectFiles:true,canSelectFolders:false,canSelectMany:false,title:"选择 Bedrock Dedicated Server 可执行文件"});
    if (!selected?.[0]) throw Error("未选择 Bedrock Dedicated Server");
    await settings.update("bedrockServer",selected[0].fsPath,folder ? vscode.ConfigurationTarget.WorkspaceFolder : vscode.ConfigurationTarget.Global);
    return selected[0].fsPath;
  }));
  context.subscriptions.push(vscode.commands.registerCommand("rimeweave.levilaminaServer", async () => {
    const current = settings().get<string>("levilaminaServer");
    if(current&&existsSync(current))return current;
    const selected=await vscode.window.showOpenDialog({canSelectFiles:true,canSelectFolders:false,canSelectMany:false,title:"选择 LeviLamina 的 bedrock_server_mod.exe"});
    if(!selected?.[0])throw Error("请选择 LeviLamina 修改后的服务器可执行文件");
    return remember("levilaminaServer",selected[0].fsPath);
  }));
  context.subscriptions.push(vscode.languages.registerCodeLensProvider(
    [{language:"typescript",scheme:"file"},{language:"typescriptreact",scheme:"file"}],
    {provideCodeLenses(document){
      if(!vscode.workspace.isTrusted)return [];
      let dir=dirname(document.uri.fsPath);
      while(!existsSync(join(dir,"rimeweave.json"))){
        const parent=dirname(dir);if(parent===dir)return [];dir=parent;
      }
      const project=vscode.Uri.file(join(dir,"rimeweave.json"));
      const lenses:vscode.CodeLens[]=[];
      for(let line=0;line<document.lineCount;line++){
        if (/^\s*@Preview\b|\b(?:const|let|var)\s+[$\w]+\s*=\s*(?:[$\w]+\.)?Preview\s*\(/.test(document.lineAt(line).text))
          lenses.push(new vscode.CodeLens(document.lineAt(line).range,{title:"$(preview) Preview HUD",command:"rimeweave.hud-preview",arguments:[project]}));
      }
      return lenses;
    }}
  ));
  registerDesign(context);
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
          if (id === "agent") {
            await pickAgent(cwd);
            return sidebar.refresh();
          }
          if (["generate","build","check","watch","debug","preview"].includes(id)) {
            for(const doc of vscode.workspace.textDocuments) {
              if(doc.isDirty && doc.uri.fsPath.startsWith(join(cwd,"design")+sep) && doc.uri.fsPath.endsWith(".md") && !(await doc.save())) return;
            }
          }
          const cli = resolveProjectCli(cwd);
          if (!cli)
            return vscode.window.showErrorMessage("请先在项目中运行 npm install");
          const program = realpathSync(cli);
          if(id==="hud-preview"){try{await openHudPreview(context,program,cwd);}catch(e){void vscode.window.showErrorMessage(String(e));}return;}
          if (id === "debug") {
            if (folder && join(folder.uri.fsPath, ".") === join(cwd, ".")) {
              const configurations = vscode.workspace
                .getConfiguration("launch", folder.uri)
                .get<vscode.DebugConfiguration[]>("configurations", []);
              const configured = configurations.find(
                (item) =>
                  typeof item.name === "string" &&
                  (selectedLaunchName ? item.name === selectedLaunchName : item.rimeweave !== true),
              );
              if (configured) {
                if (
                  !configured.preLaunchTask &&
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
            void vscode.window.showErrorMessage("请在项目的 launch.json 中配置游戏调试，并将项目文件夹加入工作区。");
            return;
          }
          const args = [program, id === "benchmark" ? "benchmark-engines" : id];
          if(id === "generate") args.push("--force");
          if (id === "watch" || id === "build") {
            const target =
              selectedTarget ??
              (await vscode.window.showQuickPick(
                ["按项目配置", "wiki", "fabric", "neoforge", "forge", "bedrock", "netease", "levilamina"],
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
