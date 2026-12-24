<p align="center">
  <img src="docs/images/rimeweave.svg" width="100%" alt="Rimeweave · Minecraft Mod Framework">
</p>

<h1 align="center">一次编写，多地运行。</h1>

<p align="center">
  <strong>自然语言写玩法，TypeScript 写代码。两种方式都能跨平台。</strong><br>
  同一个 Minecraft 项目，生成 <strong>Fabric</strong>、<strong>NeoForge</strong>、<strong>Forge</strong> 模组、<strong>基岩版</strong>附加包及 <strong>LeviLamina</strong> 插件。
</p>

<p align="center">
  <a href="#快速开始"><strong>快速开始</strong></a>　·　
  <a href="#用自然语言开发-mod">自然语言开发</a>　·　
  <a href="docs/wiki.md">离线 Wiki 与模拟器</a>　·　
  <a href="docs/agent-plugins.md">Agent 插件</a>　·　
  <a href="#你可以用它做什么">功能一览</a>　·　
  <a href="examples/README.md">浏览示例</a>　·　
  <a href="#平台与版本">平台与版本</a>　·　
  <a href="docs/architecture.md">架构设计</a>　·　
  <a href="#一起完善-rimeweave"><strong>参与开发</strong></a>
</p>

**我们正在尝试打造第一个让自然语言和代码都能跨平台、跨版本开发 Minecraft Mod 的框架。** 你可以从一句玩法描述开始，也可以直接用 TypeScript 控制事件、实体与界面。两条路径共用同一个 SDK 和同一套平台编译器。我们希望和更多 Mod 作者一起，把这次尝试带到更多游戏版本。

## 用自然语言开发 Mod

> 雪原里，玩家靠高处的海晶灯找到回家的路。怎样让路标免遭破坏，又不影响山下的建筑？

在 [雪原驿站](examples/design) 的 `design/station.md` 里写下这条规则。

```md
# 雪原驿站

## 路标保护

阻止任何玩家破坏 Y 坐标大于等于 80 的海晶灯（minecraft:sea_lantern），其他方块照常处理。
```

如果另一条规则又允许所有人在同一高度拆灯，谁说了算？点击 **检查项目**，编译器会把冲突指回两句原文。直接改 Markdown，再次编译。

[![VS Code 中的雪原驿站，左侧选择 Agent，右侧两条矛盾的路标规则被标红，下方显示中文诊断](docs/images/rimeweave-design.png)](docs/images/rimeweave-design.png)

| 写玩法时 | Rimeweave 在做什么 |
| --- | --- |
| 在 `design/` 里写 Markdown | 语言服务器就地检查结构，提供补全、悬停提示与章节导航。输入时无需调用模型。 |
| 第一次编译 | Agent 结合整个项目生成 TypeScript 和编译记忆。每段代码都关联原句，经过 SDK 类型检查再打包。 |
| 只改离站广播 | 保留路标、预警和到站逻辑。只为改动及其依赖重新生成代码，其他规则用摘要参与冲突检查。 |
| 再次构建同一份设计 | 命中本地缓存，跳过模型调用。构建器为各平台生成对应的模组或附加包。 |

**现在试试**　从框架根目录创建项目，安装依赖并登录 Codex CLI 或 Claude Code。也可以用 [DSH 或 Operit 插件](docs/agent-plugins.md) 让当前对话里的 AI 完成编译。

```sh
node lib/cli.mts create ../SnowPost --design
cd ../SnowPost
npm install
npm run build -- bedrock
```

[完整示例](examples/design)　·　[语法与缓存](docs/design.md)　·　[VS Code](tools/vscode)　·　[DSH](tools/dsh)　·　[Operit](tools/operit)　·　[编译 Skill](skills/rimeweave-design/SKILL.md)

## 一份代码，多平台运行

比如，给你的服务器加一条规则：玩家进服时向全服打招呼，任何人都不能挖掉钻石块。

```ts
import { events, world } from "@dec-development/rimeweave/runtime";

events.player.join.subscribe(({ player }) => {
  world.sendMessage(`欢迎 ${player.name} 来到雪原！`);
});

events.block.break.before.subscribe((event) => {
  if (event.block.typeId === "minecraft:diamond_block") event.cancel();
});
```

这段代码放在 `src/main.mts`。Rimeweave 负责接入各端的玩家和方块事件；在 `rimeweave.json` 的 `targets` 中选择 `fabric`、`neoforge`、`forge`、`bedrock` 或 `levilamina`，即可构建相应的游戏包。

## 你可以用它做什么

| 能力 | 已实现的功能 | 源码与文档 |
| --- | --- | --- |
| **自定义方块** | 贴图、硬度、爆炸抗性、发光、掉落和放置、交互、破坏回调 | [方块与物品示例](examples/blocks-items/src/main.mts) · [API](docs/blocks-items.md) |
| **自定义物品** | 食物、蓄力、使用动画、冷却、耐久、使用与消耗回调 | [完整物品示例](examples/items/src/main.mts) · [物品 API](docs/items.md) |
| **配方与工作台** | 合成、烹饪、切石、锻造和自定义工作台 | [配方 API](docs/recipes.md) |
| **容器与库存** | 自定义槽位、堆叠拆分、库存持久化与酿造进度显示 | [库存 API](docs/containers.md) · [容器 UI](docs/container-ui.md) · [寒霜酿造台](examples/container-ui/src/brewing.mts) |
| **伤害与战斗** | 类型、抗性、暴击、主动伤害拦截与原生伤害信号 | [战斗 API](docs/combat.md) |
| **远程武器** | 弓、弩、投掷物、弹射物注册、蓄力和命中事件 | [远程武器示例](examples/items/src/ranged-weapons.mts) · [API](docs/ranged-weapons.md) |
| **装备与模型** | 四件套盔甲、副手饰品、穿戴与取下事件，共享 Blockbench 手持和盔甲模型 | [模型与装备](docs/items.md#装备) |
| **自定义生物** | 原生 AI、动作、动画时间轴、受伤和交互回调 | [实体示例](examples/custom-entity/src/entities.mts) · [触发器示例](examples/custom-entity/src/listener.mts) |
| **粒子特效** | TypeScript 表达式、类型化变量、贴图和 Snowstorm 导入 | [粒子示例](examples/particles/src/particles.mts) · [粒子 API](docs/particles.md) |
| **玩家与实体运行时** | 原生装备槽、库存交换、经验、游戏模式、姿态、朝向与屏幕提示 | [玩家运行时](docs/player-runtime.md) |
| **游戏事件与逻辑** | 玩家进出、方块与物品交互、同步取消、定时器、命令和世界接口 | [事件示例](examples/runtime/src/main.mts) · [事件 API](docs/events.md) |
| **通用引擎工具** | 局部空间命中、运动回溯、多方块装配、大容量数据、时间轴和粒子管理 | [引擎 API](docs/engine.md) |

框架还提供 **VS Code 游戏调试**、保存后自动构建、离线模拟预览与运行时性能基准。所有接口都带有 TypeScript 类型声明，可直接在编辑器中获得补全和类型提示。

### 自定义装备只需要一份声明

例如，为雪原冒险制作一件有独立模型的头盔。给它原生防御、耐久和附魔能力，再写一段穿戴回调。

```ts
import { defineItem } from "@dec-development/rimeweave/item";
import { world } from "@dec-development/rimeweave/runtime";

export const frostHelmet = defineItem({
  id: "frost_helmet",
  texture: "textures/item/helmet",
  durability: 220,
  equipment: {
    slot: "head",
    protection: 3,
    enchantability: 12,
    texture: "textures/armor/frost",
    geometry: "models/armor/frost_helmet.geo.json",
  },
  onEquip(self, player) {
    world.sendMessage(`${player.name} 穿上了冰霜头盔！`);
  },
});
```

模型和贴图放在 `assets/`，框架自动发现声明并生成对应的 Java 原生模型和基岩 attachable。普通物品可通过同样的方式定义立体手持模型。

仓库中的 [冰霜装备示例](examples/items) 已包含这些资源，还有冰霜炖汤、蓄力法器、全套盔甲和副手饰品。想直接构建它，可以在框架根目录运行以下命令。

```sh
node lib/cli.mts build --project examples/items
```

进入对应游戏后，用 `/give @s winter_items:frost_helmet` 获得头盔。当前自定义模型适配范围及各端属性差异见 [物品行为与模型](docs/items.md)。

HUD 支持统一 TS 布局与状态绑定、基岩 JSON UI、Java 原生 HUD 和 `Preview` 实时预览，见 [HUD 指南](docs/hud.md) 与 [示例](examples/hud/src/overlay.mts)。

## 把 Mod 编译成一本能玩的图鉴

![离线图鉴中的夜航鲸，展示三维模型、动画时间轴与条目缩略图](docs/images/wiki-gallery.png)

```sh
node lib/cli.mts build wiki -p examples/lanternwake
```

打开 `dist/` 里的单个 HTML，就能旋转夜航鲸、逐帧观察双鳍、阅读设计意图，再进入方块世界测试交互。网页可离线分发。给普通构建加上 `--wiki`，即可同时输出游戏包与图鉴。

[查看示例](examples/lanternwake) · [模拟器截图](docs/images/wiki-simulator.png) · [编写条目和导入地图](docs/wiki.md) · [独立模拟器 SDK](simulator/README.md)

## 快速开始

准备好 **Node.js 22.18+** 和 **npm**。构建 Java 模组还需要 **JDK 21** 和 **curl**。

```sh
git clone https://github.com/DEC-Development/Rimeweave.git
cd Rimeweave
npm ci
node lib/cli.mts create ../SkyGarden
cd ../SkyGarden
npm install
npm run check
npm run preview -- 300
```

不用启动 Minecraft。默认示例每 100 tick 给模拟玩家 Alex 发一条消息，看到下面三行，就说明脚本已经跑起来了。

```text
[100] Alex: Tick 1
[200] Alex: Tick 2
[300] Alex: Tick 3
```

现在把 `src/main.mts` 换成最前面的游戏事件示例，执行 **`npm run build`**。打开 `dist/`，你会看到两个 Java 模组和一个基岩版附加包。只想构建基岩版可以运行 `npm run build -- bedrock`。开发时用 `npm run dev` 监听保存并重新构建，游戏内重载方式取决于平台。

> SDK 暂未发布到 npm。脚手架通过本地 `file:` 依赖连接仓库，移动目录后请更新项目的 `package.json`。中文目录名可以显式指定 ID，例如 `node lib/cli.mts create ../浮岛 --id sky_garden`。

## 平台与版本

默认项目使用 `runtime` 模式。构建器将 TypeScript 编译成 JavaScript，交给各端的游戏运行时执行。下表列出当前适配的版本，**同一平台的更多游戏版本仍待适配**。

| 目标 | 游戏与依赖 | 产物 | 验证进度 |
| --- | --- | --- | --- |
| Fabric | Java 1.21.1 · Fabric API 0.116.12+1.21.1 或更高 | `.jar` | Windows 实机跑通 V8、QuickJS、实体创建和 V8 协议断点，装备示例已构建 |
| NeoForge | Java 1.21.1 · NeoForge 21.1.x | `.jar` | 实体与装备示例已构建，待实机验证 |
| Forge | Java 1.21.1 · Forge 52.1.22 | `.jar` | 真实服务器运行 V8、持久化及自定义实体、方块、物品注册 |
| 国际基岩版 | 1.21.50（默认）、1.21.120、1.26.32、1.26.50、1.26.70 · [Script API 版本](docs/compilation.md#基岩版依赖) | `.mcaddon` | 装备示例已构建，已通过模拟 Script API 测试，各版本仍待实机验证 |
| 网易版 | 仅支持[规则模式](examples/rules/src/main.mts) | `.zip` | 可生成命令、实体、方块、物品和模型数据，TypeScript 运行时尚未接入 |
| LeviLamina | Bedrock 1.21.120 · 1.7.5 · LegacyScriptEngine Node.js 0.16.1 | `.zip` | 真实服务器加载插件与行为包，运行 TS、持久化及插件热重载 |

Forge 和 LeviLamina 已加入现有 runtime 与 rules 示例的构建配置，直接选择对应目标即可构建。LeviLamina 默认使用 Script API。各端具体能力见 [编译架构](docs/compilation.md)。

> **分发说明**　Java 脚本由框架内置的 V8 运行时执行。Java 包只包含构建机器对应的操作系统和 CPU 架构的原生库，文件名会标明平台。跨系统或架构分发时需要分别构建。Linux 和 macOS 仍待实机验证。

新增的物品、装备和共享模型已完成三端构建，仍待实机验证。各端的游戏机制和模型能力存在差异。例如 NeoForge 尚未提供方块破坏后事件，通用实体模型和动画的 Java 渲染仍待完善，物品和盔甲模型当前支持静态立方体几何。API 文档提供了各功能的具体支持范围。

## 一起完善 Rimeweave

我们想知道，你最想把哪个 Mod 带到另一个版本？欢迎[开一个 Issue](https://github.com/DEC-Development/Rimeweave/issues/new)，告诉我们它现在跑在哪里、想去哪个版本，以及移植时最费力的那一步。

| 你手边有… | 可以从这里开始 |
| --- | --- |
| 一个能进游戏的客户端 | 跑一次[冰霜装备示例](examples/items)或[事件示例](examples/runtime)，观察穿戴、模型渲染、消耗回调或方块保护。反馈时附上系统、游戏版本、加载器和实际结果。 |
| 一个正在做的 Mod | 挑一段最想复用的玩法写成[小示例](examples/README.md)，把必须为某个平台单独写的部分标出来。 |
| 一个想适配的版本 | 从[架构设计](docs/architecture.md)找到对应的平台实现，先接通一个事件，带上测试提交 [Pull Request](https://github.com/DEC-Development/Rimeweave/pulls)。 |

在仓库根目录运行 `npm test` 执行自动化测试。提交时请写明测过哪些环境，尤其欢迎来自 NeoForge、基岩版和不同操作系统的实机反馈。

## 开发参考

[世界渲染](docs/render.md) · [视差窗口示例](examples/render/README.md) · [示例源码](examples/render/src/main.mts)

<details>
<summary><strong>运行时 API、定时任务与规则模式</strong></summary>


`rimeweave.json` 的 `mode` 为 `runtime` 时执行 TypeScript 逻辑，默认目标是 `fabric`、`neoforge` 和 `bedrock`。旧项目不设置 `mode` 时继续使用 `rules`，新建规则项目可以运行 `rimeweave create ../项目名 --rules`。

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

通过 `defineParticle(id, variables, definition)` 在任意由入口导入的 TypeScript 模块中声明粒子，并使用 `particles.spawn(effect, position, variables)` 播放。构建器自动发现声明，把类型化数值回调转换成公共表达式树，基岩后端生成 Molang，Java 后端直接生成原生客户端代码。变量映射仅传递数值。Snowstorm 导出的 JSON 仍可放入 `assets/particles/` 并使用标识符播放。支持范围与完整用法见 [粒子系统](docs/particles.md) 和 [类型化粒子示例](examples/particles/src/particles.mts)。网易 TS 运行时仍未接入。

全局游戏事件按领域分组，例如 `events.player.join.subscribe(listener)`、`events.block.break.before.subscribe(listener)`。事件参数自动推导，返回函数可取消订阅；也可通过 `events.on(name, listener)` 按名称订阅。Fabric、NeoForge 和国际基岩已接线玩家进入与离开、方块破坏前、方块交互前、物品使用前及 tick。Fabric 和基岩还提供方块破坏后事件，基岩提供物品使用后事件。方块破坏前事件可同步调用 `event.cancel()`。参见 [事件 API](docs/events.md) 和 [事件示例](examples/runtime/src/main.mts)。

规则模式生成游戏命令，也支持数据化的内容定义和资源，四端产物仍待实机验证。选择网易目标构建运行时项目会报错。

</details>

<details>
<summary><strong>Java 引擎与基岩版资源布局</strong></summary>

构建支持在 `rimeweave.json` 的 `minecraft` 字段按平台选择版本范围，也可使用 `rimeweave build fabric --minecraft ">=1.21.1 <1.22"`。范围只筛选已注册后端支持的版本，每个版本独立输出；项目可用 `compilerModules` 替换原生编译后端。内置 Java 后端仍支持 1.21.1。配置、扩展示例与 SDK 边界见 [编译架构](docs/compilation.md)。

Java 目标使用 Minecraft 1.21.1、JDK 21，Fabric 需要 Fabric API 0.116.12+1.21.1 或更高版本，NeoForge 使用 21.1.x。框架内置 V8 执行编译后的脚本，普通构建与游戏调试共用同一种宿主，项目无需配置脚本引擎。构建时下载并校验运行时依赖，产物包含各依赖和许可证。每个模组使用独立的引擎类加载器。公共接口之外的 Java 原生 API 访问尚未提供。

V8 仍属实验性，生成的 JAR 只包含构建机器的操作系统与 CPU 架构对应的原生库，文件名会标注平台；其他平台需要分别构建。QuickJS WebAssembly 仍通过 Chicory 在 JVM 上运行，供引擎基准对比使用。Fabric 中的 V8 已进行真实游戏验证，NeoForge 尚未进行真实游戏验证。

基岩目标默认使用 Minecraft 1.21.50 和 `@minecraft/server` 1.16.0，生成 `.mcaddon`。选择其他版本时，构建器按游戏版本和启用的功能写入 [Script API 依赖](docs/compilation.md#基岩版依赖)。模型、贴图、材质、动画与粒子等公共资产统一放入 `assets/`，构建器自动生成基岩资源包 manifest 和行为包依赖，并将共享贴图打入 Java 模组。平台专属行为包文件仍可放进 `native/behavior/` 或 `native/bedrock/`。旧项目的 `native/resource/` 布局兼容，已有文件不能覆盖生成的 manifest 或脚本。

</details>

<details>
<summary><strong>自定义实体、动作与动画（实验性）</strong></summary>

在应用入口或入口导入的任意 TS 模块中调用 `defineEntity` 声明实体，构建器自动收集资源定义并接入运行时回调。当前可生成国际基岩版和网易版行为包实体文件，以及 Fabric、NeoForge 自定义实体。网易目标目前只能用于规则模式，网易 TypeScript 运行时仍未实现。

```ts
import { defineEntity } from "@dec-development/rimeweave/entity";
export const snowFox = defineEntity({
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
});
```

框架生成服务端实体定义、生命值、碰撞和行为组件。共享 `client.geometry` 和 `client.texture` 同时用于 Java 原生骨骼渲染与基岩客户端声明，模型和贴图分别放在 `assets/models` 与 `assets/textures`。首次构建会使用 Gradle 下载依赖。

普通实体与 Boss 都可以使用 `actions` 和 `on`。例如 `on: { hurt: "casting" }` 让哨兵受击就施法，Boss 可以在 `hurt(entity, current)` 中按血量和当前动作选择硬直、转阶段或连招。动作统一控制 AI、动画、材质层和时间轴，`client.locomotion` 负责待机与行走。见 [实体动作与动画](docs/entity-visuals.md) 和 [共用施法动作的两个实体](examples/entity-visuals/src/main.mts)。

在游戏脚本中，可用 `world.spawnEntity("<项目ID>:snow_fox", { dimension: "overworld", x: 0, y: 64, z: 0 })` 创建已注册实体并获得 id 和 typeId。调用位置需处于已加载区块和游戏允许的执行时机。Fabric 的 QuickJS、V8 桥接和实体注册已在真实游戏中验证；基岩桥接尚待真实游戏验证。

简单生物可以直接写 `on.interact(self)` 和 `on.hurt(self)`。存在命名动作时，回调可以返回下一个动作名。通过 `on.change(self, previous, current)` 观察游戏已应用的动作。见[受惊的霜灵](examples/custom-entity/src/entities.mts)和[直接响应交互的生物](examples/custom-entity/src/listener.mts)。

方块和物品同样把逻辑放在定义上。方块的 `onInteract(self, player)` 可以直接修改 `self.data`，`render(self)` 决定模型和亮度。物品的 `onUse(self, player)` 可以用 `player.raycast(20)` 瞄准，再用 `self.damage(1)` 消耗耐久。详见[方块与物品脚本](docs/blocks-items.md)。

</details>

<details>
<summary><strong>VS Code 调试与离线预览</strong></summary>

`npm run dev` 保存后重新构建。`npm run check` 检查 TypeScript。`npm run preview -- 300` 以单名模拟玩家运行 300 tick，模拟消息和命令。基岩的直接原生导入需要游戏环境，不能用这个模拟器执行。

在 SDK 根目录运行 `npm run extension`，通过 VS Code 的“从 VSIX 安装”安装 `dist/rimeweave.vsix`。插件依赖 Mojang 的 Minecraft Bedrock Debugger。新建运行时项目包含“Rimeweave: 基岩版游戏调试”配置：首次运行选择官方 Bedrock Dedicated Server 可执行文件，之后使用保存的 `rimeweave.bedrockServer` 路径。F5 或侧边栏调试会构建基岩包，启动项目目录下的独立开发服务器，然后使用 Mojang 调试器连接脚本调试端口。结束调试时通过项目专属本地控制通道请求服务器退出。此流程目前尚未在真实 BDS 中验证。已有项目需要重新生成或手动添加对应的任务和启动配置。

新项目包含 Fabric、NeoForge、Forge、基岩版及 LeviLamina 游戏调试配置。LeviLamina 由 Minecraft Bedrock Debugger 连接实际开发服务器。首次运行时选择包含 `versions` 的游戏目录、对应的 1.21.1 游戏配置，Fabric 还需选择 Fabric API JAR；框架在项目目录下启动独立客户端，请在客户端中创建或进入独立世界，以便游戏加载脚本并连接 V8 调试协议。启动配置为连接预留五分钟。Fabric 已在真实游戏中验证 V8 协议断点，但 VS Code 中的 TypeScript 源码断点和 NeoForge 真实游戏仍待验证。停止调试会断开调试桥；请自行关闭客户端以正常保存世界。网易游戏内调试尚未接入。项目中的预览命令用于离线查看逻辑，不是游戏调试。热编译更新构建产物，游戏内重新加载取决于目标平台。

</details>

<details>
<summary><strong>性能分析与引擎基准</strong></summary>

`rimeweave profile 10000` 在 Node 中运行当前项目的模拟逻辑，统计回调次数、平均值、P95、最大耗时和桥接调用次数。`rimeweave benchmark 200` 使用固定的 Java QuickJS 工作负载，分别测试 0、1、20 名模拟玩家，每组预热 20 tick 后采样 200 tick，并输出启动耗时和每 tick 统计。这些测试不执行真实游戏服务器逻辑，不能代表游戏内的帧率或实际负载。侧边栏的“引擎基准”运行下面的引擎对比。

`rimeweave benchmark-engines 200` 使用相同脚本和模拟玩家对比 JVM 中的 QuickJS 与 V8，分别启动三个独立进程、每个场景预热 100 tick，输出启动耗时、tick 耗时、桥接消息数和进程驻留内存采样。该内存值不是峰值，结果也不包含真实游戏及网络负载。

</details>
