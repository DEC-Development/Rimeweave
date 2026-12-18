# Rimeweave · 霜织

Rimeweave 是 Minecraft 跨平台 TypeScript SDK。新项目使用运行时模式，TypeScript 在构建时编译为 JavaScript，逻辑在游戏或模拟器中执行。

国际版基岩、Fabric 和 NeoForge 的运行时包含玩家列表、消息、命令和定时任务桥接，基岩端支持直接导入原生 Script API。网易的脚本运行时仍在开发，运行时模式选择网易目标会明确报错。原有四端命令函数编译器仍可通过 `--rules` 创建项目使用，它只执行生成的游戏命令。

## 创建项目

需要 Node.js 22.18+、npm。构建 Java 目标还需要 JDK 21 和 curl。

```powershell
git clone https://github.com/DEC-Development/Rimeweave.git
cd Rimeweave
npm ci
node lib/cli.mts create ../SkyGarden
cd ../SkyGarden
npm install
npm run check
npm run preview
npm run build
npm run dev
```

脚手架根据目录名生成 ID。中文目录可以使用 `create ../浮岛 --id sky_garden`。生成项目通过本地 file 依赖连接 SDK，移动目录时需要更新项目 package.json。当前尚未发布 npm 包。

`rimeweave.json` 的 `mode` 为 `runtime` 时执行 TypeScript 逻辑，默认目标是 `fabric`、`neoforge` 和 `bedrock`。旧项目不设置 `mode` 时继续使用 `rules`，新建规则项目可以运行 `rimeweave create ../项目名 --rules`。

## 运行时接口

```ts
import { system, world } from "@dec-development/rimeweave/runtime";

let count = 0;
system.runInterval(() => {
  count++;
  for (const player of world.getPlayers()) {
    player.sendMessage(`${player.name}，这是第 ${count} 次提醒`);
    if (count === 3) player.runCommand("say hello");
  }
}, 100);
```

公共接口提供 `world.sendMessage`、`world.getPlayers`、玩家 `id`、`name`、`sendMessage`、`runCommand`，以及 `system.runInterval`、`system.clearRun`。基岩项目还可以直接 `import { world } from "@minecraft/server"` 使用原生 Script API。脚手架提供相应版本的类型声明。不要在游戏脚本初始化阶段访问尚未就绪的 world，可以放在定时回调中。

Java 目标使用 Minecraft 1.21.1、JDK 21，Fabric 需要 Fabric API 0.116.0+1.21.1 或更高版本，NeoForge 使用 21.1.x。JavaScript 由 QuickJS 执行，通过 Chicory 在 JVM 上运行 WebAssembly。构建时下载并校验运行时依赖，产物包含各依赖和许可证。每个模组使用独立的引擎类加载器。公共接口之外的 Java 原生 API 访问尚未提供。

基岩目标使用 Minecraft 1.21.50 和 `@minecraft/server` 1.16.0，生成 `.mcaddon`。将行为包文件放进 `native/behavior/` 或 `native/bedrock/`。可在 `native/resource/` 放完整资源包及 `manifest.json`，打包时会自动在行为包中加入资源包依赖。已有文件不能覆盖生成的 manifest 或脚本。

## 开发工具

`npm run dev` 保存后重新构建。`npm run check` 检查 TypeScript。`npm run preview -- 300` 以单名模拟玩家运行 300 tick，模拟消息和命令。基岩的直接原生导入需要游戏环境，不能用这个模拟器执行。`npm run debug` 使用 Node Inspector 调试模拟器和项目源码。

在 SDK 根目录运行 `npm run extension`，然后在 VS Code 中选择“从 VSIX 安装”并安装 `dist/rimeweave.vsix`。活动栏中的 Rimeweave 侧边栏提供创建项目、构建、热编译、模拟运行、调试和编辑配置。脚手架生成的 `.vscode/tasks.json` 和 `.vscode/launch.json` 包含构建任务与“Rimeweave: 模拟调试”，安装扩展并打开项目后可在“运行和调试”中选择它，按 F5 会先执行项目配置的目标构建，成功后启动调试。侧边栏按钮使用选中的 VS Code 启动配置，构建失败时不会自动启动调试。默认调试使用 Node 模拟器，其断点不连接游戏进程。热编译更新构建产物，游戏内重新加载取决于目标平台。

## 开发状态

- 基岩运行时已经过模拟 Script API 的自动化测试，真实游戏内加载尚未验证。
- Java 端的 QuickJS 运行时已在 Windows x64 的 JVM 上，通过实际构建的 Fabric、NeoForge JAR 和模拟宿主测试。测试覆盖定时闭包、玩家桥接以及两个模组的隔离。真实游戏、Linux 和 macOS 尚未验证。Fabric 运行时包需要安装 Fabric API。
- `research/netease-runtime/` 是 Python 2.7 和 Js2Py 原型，已通过模拟宿主测试，尚未在网易 ModSDK 环境验证，也没有接入主构建。
- [原规则模式示例](example/src/main.mts) 保留了四端命令函数生成，实际加载环境尚未验证。

运行 `npm test` 执行自动化测试。运行时和原生桥接还需在对应版本的真实客户端或服务器中验证。

## 性能测试

`rimeweave profile 10000` 在 Node 中运行当前项目的模拟逻辑，统计回调次数、平均值、P95、最大耗时和桥接调用次数。`rimeweave benchmark 200` 使用固定的 Java QuickJS 工作负载，分别测试 0、1、20 名模拟玩家，每组预热 20 tick 后采样 200 tick，并输出启动耗时和每 tick 统计。这些测试不执行真实游戏服务器逻辑，不能代表游戏内的帧率或实际负载。侧边栏提供模拟性能分析和 QuickJS 基准入口。
