# 架构与目录职责

公共 API 和运行时绑定在 `sdk/`，构建与开发工具在 `lib/`，Java 宿主在 `runtime/`，VS Code 集成在 `tools/vscode/`。实体定义是原生资源和运行时代码绑定的共同来源。

## 从哪里改

下表路径相对 `lib/`。跨平台的声明和校验从 `compiler/` 查起，特定平台的生成结果从 `platforms/` 查起。

| 修改内容 | 入口与分工 |
| --- | --- |
| 命令、项目配置与路径 | `cli.mts` 解析参数，`project/config.mts` 读取配置，`project/paths.mts` 统一解析框架与 SDK 路径。 |
| 声明识别与静态求值 | `compiler/declarations.mts` 的 `discoverDeclarations` 负责收集声明。`declarations/` 下的 `symbols.mts`、`walk.mts` 分析符号和遍历源码，`evaluate.mts`、`calls.mts` 处理求值和调用，`registry.mts`、`register.mts`、`objects.mts` 负责登记。 |
| 内容校验与资源引用 | `compiler/prepare.mts` 的 `prepareContent` 汇总声明、资源和规则。`compiler/content.mts` 调度内容校验，`compiler/content/shared.mts` 检查方块和物品共用的 ID、纹理、名称和回调，专属校验在 `compiler/blocks/`、`items/`、`recipes/`、`status/` 等同级目录。 |
| 实体与动画条件 | `compiler/entities/` 下的 `registry.mts`、`validate.mts` 负责实体加载与校验，`visuals.mts` 加载视觉资源，`visual-condition.mts` 是条件和数值表达式入口。`visual/` 中的 `parse.mts`、`expression.mts`、`normalize.mts` 处理解析、类型和归一化，`emit.mts` 输出 Molang 或 Java，公式和时钟见 `formula.mts`、`clock.mts`。 |
| 规则与运行时绑定 | `compiler/rules/compile.mts` 编译规则，`commands.mts` 转换命令。方块、物品与实体的脚本绑定入口分别在 `compiler/content-entry.mts` 和 `compiler/entities/entry.mts`。 |
| 后端、版本和产物 | `build/build.mts` 调度构建，`build/registry.mts` 管理后端，`build/backends.mts` 列出内置目标和版本并调用平台编译器，`build/resources.mts` 合并资源。 |
| 调试与预览 | `dev/java/`、`dev/bedrock/` 管理游戏进程和调试会话，`dev/preview/` 预览规则、运行时和世界生成，`dev/ui/` 预览界面，`dev/benchmark/` 放 JVM 引擎基准。 |

## 平台生成入口

以下路径相对 `lib/platforms/`。

| 修改内容 | 入口与分工 |
| --- | --- |
| Java 通用生成 | `java/compile.mts` 统筹三个加载器。`java/` 下按 `content/`、`entities/`、`render/`、`ui/`、`worldgen/` 分工，`runtime/` 负责宿主桥接和 LLVM AOT 代码生成，`versions/` 存放版本定义。 |
| Java 加载器差异 | Fabric 从 `fabric/entities.mts` 进入，世界视图见 `fabric/world-view.mts` 和 `fabric/world/`。NeoForge 和 Forge 共用 `neoforge/entities.mts` 入口，Forge 专用源码、运行时和工具链在 `forge/`。 |
| 基岩版 | `bedrock/compile.mts` 组装资源包和行为包，`bedrock/runtime.mts` 与 `bedrock/runtime/` 适配 Script API。`bedrock/` 下按 `content/`、`entities/`、`creative/`、`storage/`、`ui/`、`worldgen/`、`world-view/` 分工。 |
| 网易版与 LeviLamina | 网易规则模式从基岩编译流程进入 `netease/pack.mts`，内容、界面、世界生成和 Python 脚本见 `netease/` 下的 `content/`、`ui/`、`worldgen.mts` 和 `scripts.mts`。`levilamina/pack.mts` 组装插件与配套基岩包，宿主在 `levilamina/host.mts`。 |
| 共享脚本打包 | Java 的 `java/script.mts` 和 LeviLamina 的 Node 模式共用 `native-runtime.mts` 生成 SDK 绑定并打包项目脚本。LeviLamina 默认走基岩 Script API。 |
| 结构模板与 NBT | `structures/templates.mts` 烘焙模板，`structures/landmark-pieces.mts` 处理地标分片，`structures/nbt-tags.mts`、`structures/nbt-codec.mts` 定义标签和编解码。将 `.mcstructure` 转成 Java 结构从 `java/structure-nbt.mts` 进入，具体映射在 `java/worldgen/structure-*.mts`。 |
| 配方、战利品与地图放置 | `recipes.mts`、`loot.mts` 生成各端资源，`placement.mts` 将允许放置的地图转换为函数文件。 |

## 依赖方向

`project/` 提供配置和路径，不依赖编译器或平台。`compiler/` 使用项目配置和 SDK，生成平台共用的编译结果，不导入 `platforms/`。`platforms/` 消费编译结果，从 `build/` 只导入 `artifacts.mts` 的产物类型。`build/` 组合编译器和平台后端，`dev/` 调用构建与编译能力管理调试和预览。

## 实体定义与代码

实体通过 `actions` 组织 AI、动画和时间轴，`on` 处理触发和选择。编译器生成平台需要的原生状态和计时器。

方块和物品在定义上声明脚本。静态分析只读取字段默认值、回调签名和 `render` 的有限返回值。运行时把事件还原为对应的实例和玩家，字段访问由宿主读写。方块按维度和位置保存，物品用手持实例标识核对写入目标。

基岩通过实体属性、组件组和原生计时器实现状态，生成的脚本事件桥负责回调。Java 共享实体源码处理 AI Goal、同步实体数据、NBT 存档和按服务器分配的事件队列。调用事件和观察到状态变化不保证处于同一 tick。

实体加载时附着绑定，卸载时释放。重新加载区块不会重放当前动作的 `onEnter`。跨加载保存的内容写入实体数据。

`examples/` 放可构建示例。依赖、生成物和测试世界进入被忽略的 `node_modules/`、`dist/`、`.rimeweave/`。本地实验位于被忽略的 `research/`，正式构建不依赖它。
