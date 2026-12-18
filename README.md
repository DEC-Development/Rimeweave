# Rimeweave · 霜织

用 TypeScript 组合 Minecraft 玩法规则，通过同一套 SDK、CLI 和 VS Code 面板开发四个平台的模组。

## 创建一个模组

准备 Node.js 22.18+（推荐 24）、npm。Java 版构建还需要 JDK 21 和 curl。首次构建会从 Fabric 和 NeoForged 的 Maven 仓库下载编译依赖，核验 SHA-256 后缓存到项目的 `.rimeweave/java/`。

```sh
git clone https://github.com/DEC-Development/Rimeweave.git
cd Rimeweave
npm ci
node lib/cli.mts doctor
node lib/cli.mts create ../SkyGarden
cd ../SkyGarden
npm install
npm run preview
npm run build
npm run dev
```

脚手架从目录名生成 ID，例如 `SkyGarden` 对应 `sky_garden`。中文目录可用 `create ../浮岛 --id sky_garden`。目标目录应尚未创建。新项目通过 npm 的本地 file 依赖链接这个 SDK，移动目录时同步调整 package.json 中的相对路径。当前版本没有发布到 npm。

## SDK

`src/main.mts` 是组合入口。把独立玩法写成 feature，按需要导入并传给 `defineMod`。

```ts
import { defineFeature, defineMod } from "@dec-development/rimeweave";

const starter = defineFeature(({ firstSeen }) => {
  firstSeen(player => {
    player.give("minecraft:apple", 2);
    player.tag("newcomer");
  });
});

const guide = defineFeature(({ every }) => {
  every(100, player => {
    player.whenTagged("newcomer", p => {
      p.message("欢迎来到浮岛！");
      p.tag("newcomer", false);
    });
  });
});

export default defineMod(starter, guide);
```

- `firstSeen` 给首次检测到的玩家执行一次，通过世界内的玩家标签记录。移除 `<id>.seen` 可重测。
- `every(n)` 按世界调度周期为在线玩家执行，首次运行时机取决于调度器启动时间。相同周期的动作按注册顺序合并。
- `tag(name, enabled)` 增删标签。 `whenTagged(name, actions, false)` 在没有该标签时执行。SDK 自动添加项目命名空间。
- `run("say hello")` 执行单行命令，省略开头的斜杠。语法不同时传入 `{ java: "...", bedrock: "..." }`。命令执行者为玩家，位置跟随玩家。物品 ID 与命令是否可用由游戏版本决定。

规则回调同步运行在构建机的 Node.js 中。TypeScript 循环和函数可以生成规则，游戏内按生成的函数执行动作。随机数和普通 JS 条件在编译时求值。不要构建未经信任的源码。当前 SDK 覆盖玩家、标签、消息、发放物品、定时与命令，尚无任意 TS 游戏运行时、方块注册或客户端 UI 抽象。

## 配置与产物

编辑 `rimeweave.json`，编辑器会通过本地 JSON Schema 提示可选字段。保持 `id` 稳定，它决定命名空间、标签和包 UUID。版本使用三段数字。入口位于 `src/`，`targets` 控制默认构建列表。参考 [示例配置](example/rimeweave.json)。

| 目标 | dist 产物 | 执行方式 |
| --- | --- | --- |
| fabric | .jar | Minecraft Java 1.21.1，Fabric Loader 0.16.14+，ModInitializer 与数据包函数 |
| neoforge | .jar | Minecraft Java 1.21.1，NeoForge 21.1.x，@Mod 与数据包函数 |
| bedrock | .mcaddon | 行为包，目标 1.21.50+，@minecraft/server 1.16.0 调度函数 |
| netease | .zip | 解压后使用 behavior_pack，ModSDK Python 服务端系统调度函数，需支持新版 execute 语法 |

Java 入口使用 javac 编译，玩法由随包加载的 tick、load 和 schedule 函数执行。网易输出为 MC Studio 开发目录压缩包，未做平台签名或上架处理。请在目标游戏版本中验证权限、命令和加载行为。

自定义文件放入 `native/java/`（两个 JAR 共用）或 `native/behavior/`（两种行为包共用）。单端文件放入 `native/<目标名>/`。相对路径对应 JAR 或行为包根目录，同路径冲突会停止构建。

## 开发与调试

在生成的项目目录运行以下命令，也可以用 `npx rimeweave --help` 查看 CLI。

| 命令 | 用途 |
| --- | --- |
| `npm run check` | 检查配置、TypeScript 与两种命令格式 |
| `npm run preview -- 300` | 模拟一个新玩家的前 300 tick，原生命令只打印 |
| `npm run debug` | 用 Node Inspector 暂停等待调试器连接 |
| `npm run dev -- bedrock` | 保存后热编译单端，省略目标则使用配置 |
| `npm run build -- fabric` | 类型检查并打包单端，传 all 强制构建四端 |

热编译监听 src、native、配置与 tsconfig，跳过完整 tsc。语法或规则编译失败时保留旧包，修复后自动继续。查看 `.rimeweave/rules.json` 可定位生成的动作。游戏进程中的模组仍需按平台重新加载或安装。

在 SDK 根目录执行 `npm run extension`，用 VS Code 的“从 VSIX 安装”选择 `dist/rimeweave.vsix`。打开已安装依赖的项目，在资源管理器展开 **Rimeweave · 霜织**。可选目标、检查、预览、热编译、打包或启动 Node 断点调试。断点作用于规则构建阶段。用“终止任务”停止监听。

## SDK 开发

`sdk/` 定义公共接口与规则结构，`lib/functions.mts` 生成命令，`lib/targets/` 负责平台入口，`tools/vscode/` 调用相同的 CLI。框架根目录的 `npm run build`、`npm run dev` 和 `npm run preview` 使用 example 项目。运行 `npm test` 检查类型、包内容、脚手架和热编译恢复。
