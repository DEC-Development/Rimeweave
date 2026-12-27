# 从一个玩法开始

在框架根目录执行一次 `npm ci`。第一次写方块和物品，先看 [main.mts](blocks-items/src/main.mts)，再看[瞄准施法](blocks-items/src/combat.mts)。

```sh
node lib/cli.mts build bedrock --project examples/blocks-items
```

将 `examples/blocks-items/dist/` 中的包载入游戏。用 `/give @s frost_content:frost_block` 放置方块，用 `/give @s frost_content:frost_staff` 测试瞄准和施法。构建其他项目时替换目录名。Java 目标使用 `fabric`、`neoforge` 或 `forge`，需要 JDK 21。LeviLamina 使用 `levilamina`。

Java 示例的 JAR 放入对应加载器的 `mods/`，使用 JNI 的包需要与本机系统和架构匹配。网易目标输出 ZIP，LeviLamina 的服务器安装见[专用示例](forge-levilamina/README.md)。以下命令均从仓库根目录执行，游戏内的 `/give` 和 `/summon` 需要命令权限。

## 用 TypeScript 写玩法

点击项目名查看独立的构建步骤、游戏指令和预期效果。右栏直接跳到对应源码。每个项目的目标列表以自己的 `rimeweave.json` 为准。

| 想做什么 | 项目 | 从这里读 |
| --- | --- | --- |
| 自定义维度、地形、遗迹与跨维度门 | [worldgen](worldgen/README.md) | [生成规则](worldgen/src/main.mts) · [结构模板](worldgen/src/structures.mts) |
| 双向传送门、模型展示与视差窗口 | [render](render/README.md) | [双向门](render/src/gates.mts) · [模型动画](render/src/turntable.mts) · [世界采集与视差](render/src/looking-glass.mts) |
| 召来夜航鲸，点亮随动画摆动的双鳍 | [lanternwake](lanternwake/README.md) | [星潮罗盘](lanternwake/src/main.mts) · [模型与飞行](lanternwake/src/whale.mts) · [星光轨迹](lanternwake/src/starlight.mts) |
| 处理事件与定时任务 | [runtime](runtime/README.md) | [玩家姿态、装备、经验与游戏事件](runtime/src/main.mts) |
| Forge 与 LeviLamina | [forge-levilamina](forge-levilamina/README.md) | [进入游戏、持久化、方块保护与定时任务](forge-levilamina/src/main.mts) |
| 定义方块和物品 | [blocks-items](blocks-items/README.md) | [放置和交互](blocks-items/src/main.mts) · [射线、耐久、飞行攻击](blocks-items/src/combat.mts) |
| 创造栏顶部分页、自定义大类、混排方块和物品 | [creative](creative/README.md) | [分组与位置](creative/src/main.mts) · [接口说明](../docs/creative.md) |
| 制作装备和武器 | [items](items/README.md) | [食物、盔甲和模型](items/src/main.mts) · [工具与修复](items/src/tools.mts) · [弓弩和投掷物](items/src/ranged-weapons.mts) |
| 编写机器 | [block-machinery](block-machinery/README.md) | [信标和多方块结构](block-machinery/src/main.mts) · [熔炉、战利品容器、红石开关](block-machinery/src/machines.mts) |
| 添加工作台和战斗规则 | [workshop](workshop/README.md) | [配方、伤害类型、抗性和暴击](workshop/src/main.mts) |
| 添加属性和效果 | [status](status/README.md) | [属性、叠层、附魔](status/src/main.mts) |
| 创建生物 | [custom-entity](custom-entity/README.md) | [直接响应交互](custom-entity/src/listener.mts) · [受惊和恢复](custom-entity/src/entities.mts) · [自定义 AI 与骑乘](custom-entity/src/goals.mts) |
| 双履带差速驾驶 | [frostfang](frostfang/README.md) | [独立炮塔、弹道和装填](frostfang/src/tank.mts) |
| 三维 IK 与地形落脚 | [iron-strider](iron-strider/README.md) | [双阶段战将、拼刀、刀光与地形步态](iron-strider/src/main.mts) |
| 制作 Boss | [entity-visuals](entity-visuals/README.md) | [连招、并行动画、打断和转阶段](entity-visuals/src/guards.mts) · [动画、材质与时间轴](entity-visuals/src/frost.mts) |
| 制作粒子 | [particles](particles/README.md) | [变量和发射器](particles/src/particles.mts) · [触发效果](particles/src/main.mts) |
| 九宫格划线 | [hud-gestures](hud-gestures/README.md) | [图案锁](hud-gestures/src/lock.mts) · [进入提示](hud-gestures/src/main.mts) |
| 冬诗动态 HUD | [winter-hud](winter-hud/README.md) | [读取玩家状态](winter-hud/src/main.mts) · [血条、法力与冷却](winter-hud/src/vitals.mts) |
| 绘制 HUD | [hud](hud/README.md) | [布局与预览](hud/src/overlay.mts) · [状态更新](hud/src/main.mts) |
| 自定义容器界面 | [container-ui](container-ui/README.md) | [寒霜酿造台](container-ui/src/brewing.mts) · [箱子布局](container-ui/src/screen.mts) · [物品变化](container-ui/src/main.mts) · [布局与交互指南](../docs/container-ui.md) |

## 用原生规则覆盖更多平台

前四个项目都支持 Fabric、NeoForge、Forge、国际基岩、LeviLamina 和网易。它们使用 rules 模式，玩法由原生资源和规则实现。界面项目单独列出目标范围。

| 项目 | 从这里读 |
| --- | --- |
| [rules](rules/README.md) | [首次进入、标签和定时规则](rules/src/main.mts) |
| [workshop-data](workshop-data/README.md) | [配方与容器](workshop-data/src/main.mts) · [工具](workshop-data/src/tools.mts) · [远程武器](workshop-data/src/ranged-weapons.mts) · [状态效果](workshop-data/src/status.mts) |
| [dungeon](dungeon/README.md) | [遗物、战利品和召唤](dungeon/src/main.mts) · [实体模板、条件行为、繁殖和昼夜决策](dungeon/src/behaviors.mts) |
| [winter-crossbows](winter-crossbows/README.md) | [多种弹药、拉弦帧与飞行增伤](winter-crossbows/src/main.mts) |
| [ui-data](ui-data/README.md) | [Forge、国际基岩、LeviLamina 与网易共用 HUD 和容器布局](ui-data/src/main.mts) |

## 编译与创作工作流

- [design](design/README.md) 用 Markdown 描述雪原驿站，按[项目说明](design/README.md)配置设计编译。
