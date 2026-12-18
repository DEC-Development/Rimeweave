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

[多个示例](examples/README.md) 覆盖规则编译、TS 运行时、自定义实体与触发器绑定。目录职责和依赖方向见 [架构说明](docs/architecture.md)。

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

Java 目标使用 Minecraft 1.21.1、JDK 21，Fabric 需要 Fabric API 0.116.0+1.21.1 或更高版本，NeoForge 使用 21.1.x。新建运行时项目在 `rimeweave.json` 中配置 `"javaEngine": "v8"`，由内嵌 V8 执行编译后的脚本，普通构建与游戏调试共用 V8 宿主。构建时下载并校验运行时依赖，产物包含各依赖和许可证。每个模组使用独立的引擎类加载器。公共接口之外的 Java 原生 API 访问尚未提供。

V8 仍属实验性，生成的 JAR 只包含构建机器的操作系统与 CPU 架构对应的原生库，文件名会标注平台；其他平台需要分别构建。已有项目可以添加 `"javaEngine": "v8"` 启用。未指定该选项的旧项目和显式配置 `"javaEngine": "quickjs"` 的项目继续通过 Chicory 在 JVM 上运行 QuickJS WebAssembly。Fabric 中的 V8 已进行真实游戏验证，NeoForge 尚未进行真实游戏验证。

基岩目标使用 Minecraft 1.21.50 和 `@minecraft/server` 1.16.0，生成 `.mcaddon`。将行为包文件放进 `native/behavior/` 或 `native/bedrock/`。可在 `native/resource/` 放完整资源包及 `manifest.json`，打包时会自动在行为包中加入资源包依赖。已有文件不能覆盖生成的 manifest 或脚本。

## 开发工具

`npm run dev` 保存后重新构建。`npm run check` 检查 TypeScript。`npm run preview -- 300` 以单名模拟玩家运行 300 tick，模拟消息和命令。基岩的直接原生导入需要游戏环境，不能用这个模拟器执行。

在 SDK 根目录运行 `npm run extension`，通过 VS Code 的“从 VSIX 安装”安装 `dist/rimeweave.vsix`。插件依赖 Mojang 的 Minecraft Bedrock Debugger。新建运行时项目包含“Rimeweave: 基岩版游戏调试”配置：首次运行选择官方 Bedrock Dedicated Server 可执行文件，之后使用保存的 `rimeweave.bedrockServer` 路径。F5 或侧边栏调试会构建基岩包，启动项目目录下的独立开发服务器，然后使用 Mojang 调试器连接脚本调试端口。结束调试时通过项目专属本地控制通道请求服务器退出。此流程目前尚未在真实 BDS 中验证。已有项目需要重新生成或手动添加对应的任务和启动配置。

新项目还包含 Fabric 和 NeoForge 游戏调试配置。首次运行时选择包含 `versions` 的游戏目录、对应的 1.21.1 游戏配置，Fabric 还需选择 Fabric API JAR；框架在项目目录下启动独立客户端，请在客户端中创建或进入独立世界，以便游戏加载脚本并连接 V8 调试协议。启动配置为连接预留五分钟。Fabric 已在真实游戏中验证 V8 协议断点，但 VS Code 中的 TypeScript 源码断点和 NeoForge 真实游戏仍待验证。停止调试会断开调试桥；请自行关闭客户端以正常保存世界。网易游戏内调试尚未接入。项目中的预览命令用于离线查看逻辑，不是游戏调试。热编译更新构建产物，游戏内重新加载取决于目标平台。

## 开发状态

- 基岩运行时已经过模拟 Script API 的自动化测试，真实游戏内加载尚未验证。
- Java QuickJS 和 V8 运行时已在 Windows 的 Fabric 1.21.1 客户端中运行；V8 协议断点和两种运行时自定义实体创建已在真实世界验证。NeoForge、Linux 和 macOS 的真实游戏尚未验证。Fabric 运行时包需要安装 Fabric API。
- 网易 TypeScript 运行时尚未接入主构建。
- [原规则模式示例](examples/rules/src/main.mts) 保留了四端命令函数生成，实际加载环境尚未验证。

运行 `npm test` 执行自动化测试。运行时和原生桥接还需在对应版本的真实客户端或服务器中验证。

## 性能测试

`rimeweave profile 10000` 在 Node 中运行当前项目的模拟逻辑，统计回调次数、平均值、P95、最大耗时和桥接调用次数。`rimeweave benchmark 200` 使用固定的 Java QuickJS 工作负载，分别测试 0、1、20 名模拟玩家，每组预热 20 tick 后采样 200 tick，并输出启动耗时和每 tick 统计。这些测试不执行真实游戏服务器逻辑，不能代表游戏内的帧率或实际负载。侧边栏的“引擎基准”运行下面的引擎对比。

`rimeweave benchmark-engines 200` 使用相同脚本和模拟玩家对比 JVM 中的 QuickJS 与 V8，分别启动三个独立进程、每个场景预热 100 tick，输出启动耗时、tick 耗时、桥接消息数和进程驻留内存采样。该内存值不是峰值，结果也不包含真实游戏及网络负载。

## 自定义实体（实验性）

在 `rimeweave.json` 中配置 `"entities": "src/entities.mts"`，该模块默认导出实体定义数组。当前可生成国际基岩版和网易版行为包实体文件，以及 Fabric、NeoForge 自定义实体。网易目标目前只能用于规则模式，网易 TypeScript 运行时仍未实现。

```ts
import { defineEntities, defineEntity } from "@dec-development/rimeweave/entity";
export default defineEntities(defineEntity({
  id: "snow_fox",
  health: 12,
  size: { width: 0.7, height: 0.8 },
  movement: 0.25,
  java: { model: "pig" },
  client: { texture: "textures/entity/snow_fox", geometry: "geometry.snow_fox" },
  behaviors: [
    { kind: "wander", priority: 4 },
    { kind: "lookAtPlayer", priority: 5 }
  ]
}));
```

框架生成服务端实体定义、生命值、碰撞和行为组件。基岩版如果配置 `client`，会生成客户端实体声明，并引用 `native/resource` 提供的资源。该目录必须包含资源包 `manifest.json`，并准备对应模型、贴图及需要的渲染资源；也可以自行提供客户端实体声明。Fabric 和 NeoForge 目前需要显式指定 `java: { model: "pig" }`，可以通过 `texture` 指定 Java 资源位置；首次构建会使用 Gradle 下载依赖。NeoForge 实体生成代码已通过官方开发依赖编译，尚未在游戏中验证；基岩与网易实体文件也尚未在真实游戏内验证。

在游戏脚本中，可用 `world.spawnEntity("<项目ID>:snow_fox", { dimension: "overworld", x: 0, y: 64, z: 0 })` 创建已注册实体并获得 id 和 typeId。调用位置需处于已加载区块和游戏允许的执行时机。Fabric 的 QuickJS、V8 桥接和实体注册已在真实游戏中验证；基岩桥接尚待真实游戏验证。

实体定义还可声明 `stateMachine`、`events` 和 `triggers`。事件的 `to` 和 `from` 定义原生转换，`run(entity)` 直接绑定 TS 代码；状态的 `after` 使用游戏计时器，`onEnter`、`onExit`、`onTick` 则执行脚本逻辑。构建器会自动装配 `rimeweave.json` 中实体入口的代码，不需要在主脚本再注册。完整用法见 [自定义实体](examples/custom-entity/src/entities.mts) 和 [仅触发器绑定](examples/entity-triggers/src/entities.mts)。

需要实例私有数据时，可提供 `controller(entity)`，返回加载、tick、状态观察、原生事件和卸载的处理函数。也可通过 `entities.bind` 手动管理绑定；同一类型只允许一个绑定。`world.getEntities(typeId)` 查询已加载实例，实体的 `state` 读取原生状态，`triggerEvent(name)` 请求原生事件。状态应用时机由游戏决定，回调观察已应用的结果。新状态与触发器功能仍需在对应游戏中验证；网易统一状态机和代码绑定尚未实现。
