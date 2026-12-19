# 示例

在仓库根目录执行 `npm ci`，然后用 `node lib/cli.mts build bedrock --project examples/custom-entity` 构建指定示例。把 `bedrock` 换成 `fabric` 或 `neoforge` 可构建相应的 Java 模组。Java 构建需要 JDK 21，首次自定义实体构建需要下载 Gradle 和游戏依赖。

| 目录 | 内容 |
| --- | --- |
| `rules` | 原有四端规则编译示例，不使用实体代码绑定 |
| `compiler-backend` | 显式替换编译后端、复用原生生成器及按游戏版本范围输出 |
| [`design`](design) | Markdown 雪原驿站，跨文件编译、定时消息、进出服广播和路标保护，[使用说明](../docs/design.md) |
| `runtime` | 在游戏中执行 TS 闭包、定时器和玩家消息 |
| `entity-ai` | 原生生物行为、优先级互斥、受伤撤退、繁殖与昼夜决策 |
| `entity-visuals` | 行为与动画状态联动、骨骼及逐面 UV、材质层、模型挂点和动画粒子时间轴 |
| `custom-entity` | 自定义实体、两端资源、原生状态机、定时转换、受伤与交互回调 |
| `entity-triggers` | 不使用状态机和控制器，直接把实体触发器绑定到 TS 函数 |
| `events` | 玩家连接、方块破坏前同步取消及破坏后监听、tick 与取消订阅 |
| `tools` | 工具、武器、耐久消耗、修复以及事件绑定 |
| `tools-data` | 四端原生工具与武器声明，适用于规则模式 |
| `workshop` | 自定义配方、容器、伤害类型、抗性、暴击与同步事件 |
| `workshop-data` | 四端工作台、配方、容器与原生生物抗性 |
| `ranged-weapons` | 自定义弓、弩、投掷物、弹射物与蓄力和命中事件 |
| `ranged-weapons-data` | 四端远程武器与弹射物原生行为 |
| `hud` | 原生 HUD、状态绑定、进度条和 @Preview |
| `hud-rules` | 网易及国际基岩 rules 模式 HUD |
| `container-ui` | 原生容器界面、自定义槽位、槽位变化回调、函数式动画和实时预览 |
| `container-ui-data` | 网易及国际基岩 rules 模式原生容器 UI |
| `items` | 食物、蓄力使用、冷却、盔甲与副手、共享立体手持和穿戴模型 |
| `blocks-items` | 自定义方块、物品、原生注册和类型化交互事件 |
| `particles` | TypeScript 粒子定义、外部类型化变量、Snowstorm 导入、瞬发及持续粒子 |

`custom-entity` 与 `entity-triggers` 的实体声明和代码都在各自的 `src/entities.mts`，由 `src/main.mts` 普通导入。粒子定义采用相同的自动发现机制。构建器生成原生注册和资源，并自动绑定回调。公共模型和贴图位于 `assets/`，Java 与基岩均能使用共享实体几何；旧示例仍可显式使用猪模型渲染预设。资源包 manifest 由构建器生成。

构建完成后，将模组或附加包加载到对应游戏，并使用示例入口给出的 `/summon` 指令创建实体。Java 和基岩的状态事件可能在不同的 tick 阶段应用，状态回调观察游戏已经应用的结果。控制器在实体加载时附着、卸载时释放；卸载不会被当作死亡。首次附着使用 `controller.onAttach`，不重放当前状态的 `onEnter`，后者仅处理绑定期间观察到的状态变化。

网易脚本运行时与统一状态机尚未接入，这两个实体示例只声明 Fabric、NeoForge 和国际基岩目标。具体平台验证范围见根目录 README。
