# 示例

在仓库根目录执行 `npm ci`，然后用 `node lib/cli.mts build bedrock --project examples/custom-entity` 构建指定示例。把 `bedrock` 换成 `fabric` 或 `neoforge` 可构建相应的 Java 模组。Java 构建需要 JDK 21，首次自定义实体构建需要下载 Gradle 和游戏依赖。

| 目录 | 内容 |
| --- | --- |
| `rules` | 原有四端规则编译示例，不使用实体代码绑定 |
| `runtime` | 在游戏中执行 TS 闭包、定时器和玩家消息 |
| `custom-entity` | 自定义实体、两端资源、原生状态机、定时转换、受伤与交互回调 |
| `entity-triggers` | 不使用状态机和控制器，直接把实体触发器绑定到 TS 函数 |
| `events` | 玩家连接、方块破坏前同步取消及破坏后监听、tick 与取消订阅 |
| `items` | 食物、蓄力使用、冷却、盔甲与副手、共享立体手持和穿戴模型 |
| `blocks-items` | 自定义方块、物品、原生注册和类型化交互事件 |
| `particles` | TypeScript 粒子定义、外部类型化变量、Snowstorm 导入、瞬发及持续粒子 |

`custom-entity` 与 `entity-triggers` 的实体声明和代码都在各自的 `src/entities.mts`，由 `src/main.mts` 普通导入。粒子定义采用相同的自动发现机制。构建器生成原生注册和资源，并自动绑定回调。公共模型和贴图位于 `assets/`，基岩包包含模型与贴图，Java 暂时使用猪模型渲染预设及同一份贴图。资源包 manifest 由构建器生成。

构建完成后，将模组或附加包加载到对应游戏，并使用示例入口给出的 `/summon` 指令创建实体。Java 和基岩的状态事件可能在不同的 tick 阶段应用，状态回调观察游戏已经应用的结果。控制器在实体加载时附着、卸载时释放；卸载不会被当作死亡。首次附着使用 `controller.onAttach`，不重放当前状态的 `onEnter`，后者仅处理绑定期间观察到的状态变化。

网易脚本运行时与统一状态机尚未接入，这两个实体示例只声明 Fabric、NeoForge 和国际基岩目标。具体平台验证范围见根目录 README。
