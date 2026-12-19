# 从一个玩法开始

在框架根目录执行一次 `npm ci`。第一次写方块和物品，先看 [main.mts](blocks-items/src/main.mts)，再看[瞄准施法](blocks-items/src/combat.mts)。

```sh
node lib/cli.mts build bedrock --project examples/blocks-items
```

将 `examples/blocks-items/dist/` 中的包载入游戏。用 `/give @s frost_content:frost_block` 放置方块，用 `/give @s frost_content:frost_staff` 测试瞄准和施法。构建其他项目时替换目录名。Java 目标使用 `fabric` 或 `neoforge`，需要 JDK 21。

## 用 TypeScript 写玩法

这些项目使用 runtime 模式，目标为 Fabric、NeoForge 和国际基岩版。每个项目只有一个入口。表中的链接直接指向对应功能的代码。

| 想做什么 | 项目 | 从这里读 |
| --- | --- | --- |
| 处理事件与定时任务 | [runtime](runtime) | [玩家姿态、装备、经验与游戏事件](runtime/src/main.mts) |
| 定义方块和物品 | [blocks-items](blocks-items) | [放置和交互](blocks-items/src/main.mts) · [射线、耐久、飞行攻击](blocks-items/src/combat.mts) |
| 制作装备和武器 | [items](items) | [食物、盔甲和模型](items/src/main.mts) · [工具与修复](items/src/tools.mts) · [弓弩和投掷物](items/src/ranged-weapons.mts) |
| 编写机器 | [block-machinery](block-machinery) | [信标和多方块结构](block-machinery/src/main.mts) · [熔炉、战利品容器、红石开关](block-machinery/src/machines.mts) |
| 添加工作台和战斗规则 | [workshop](workshop) | [配方、伤害类型、抗性和暴击](workshop/src/main.mts) |
| 添加属性和效果 | [status](status) | [属性、叠层、附魔](status/src/main.mts) |
| 创建生物 | [custom-entity](custom-entity) | [直接响应交互](custom-entity/src/listener.mts) · [受惊和恢复](custom-entity/src/entities.mts) · [自定义 AI 与骑乘](custom-entity/src/goals.mts) |
| 制作 Boss | [entity-visuals](entity-visuals) | [连招、并行动画、打断和转阶段](entity-visuals/src/main.mts) · [动画、材质与时间轴](entity-visuals/src/frost.mts) |
| 制作粒子 | [particles](particles) | [变量和发射器](particles/src/particles.mts) · [触发效果](particles/src/main.mts) |
| 绘制 HUD | [hud](hud) | [布局与预览](hud/src/overlay.mts) · [状态更新](hud/src/main.mts) |
| 自定义容器界面 | [container-ui](container-ui) | [寒霜酿造台](container-ui/src/brewing.mts) · [箱子布局](container-ui/src/screen.mts) · [物品变化](container-ui/src/main.mts) · [布局与交互指南](../docs/container-ui.md) |

## 用原生规则覆盖更多平台

前四个项目都支持 Fabric、NeoForge、国际基岩和网易。它们使用 rules 模式，玩法由原生资源和规则实现。界面项目单独列出目标范围。

| 项目 | 从这里读 |
| --- | --- |
| [rules](rules) | [首次进入、标签和定时规则](rules/src/main.mts) |
| [workshop-data](workshop-data) | [配方与容器](workshop-data/src/main.mts) · [工具](workshop-data/src/tools.mts) · [远程武器](workshop-data/src/ranged-weapons.mts) · [状态效果](workshop-data/src/status.mts) |
| [dungeon](dungeon) | [遗物、战利品和召唤](dungeon/src/main.mts) · [条件行为、繁殖和昼夜决策](dungeon/src/behaviors.mts) |
| [winter-crossbows](winter-crossbows) | [多种弹药、拉弦帧与飞行增伤](winter-crossbows/src/main.mts) |
| [ui-data](ui-data) | [国际基岩与网易共用 HUD 和容器布局](ui-data/src/main.mts) |

## 编译与创作工作流

- [design](design) 用 Markdown 描述雪原驿站，按[项目说明](design/README.md)配置设计编译。
- [compiler-backend](compiler-backend) 展示[目标版本范围](compiler-backend/rimeweave.json)和[可替换的编译后端](compiler-backend/compilers)。
