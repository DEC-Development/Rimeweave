# 雪原驿站

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina` · [示例总览](../README.md)

两份 Markdown 共同定义一个 Mod。[驿站](design/station.md) 负责三轮预警和高处海晶灯保护，[旅客登记](design/visitors.md) 负责进出服广播。

安装并登录 Codex CLI 或 Claude Code，在框架根目录执行以下命令。

```sh
npm ci
node lib/cli.mts check -p examples/design
node lib/cli.mts build -p examples/design
```

只构建国际基岩版时使用 `node lib/cli.mts build bedrock -p examples/design`。生成代码和位置映射在 `examples/design/.rimeweave/design/`，游戏包在 `examples/design/dist/`。

[项目入口](design) 包含全部设计文件，目标与入口目录在 [rimeweave.json](rimeweave.json) 中声明。

## 在游戏中试一试

1. 进入服务器，观察全服欢迎消息。保持在线，确认每 100 tick 收到一次带自己名字的预警，第三轮后停止。
2. 在 Y=79 和 Y=80 各放一盏海晶灯。前者可以破坏，后者受到保护。在同一高度再试一块普通石头。
3. 请另一位玩家离开，确认留在服务器的玩家收到了离站广播。

想体验编辑器诊断，可以在路标保护章节加一句“允许所有玩家破坏 Y 坐标大于等于 80 的海晶灯。”，然后检查项目。[格式与诊断说明](../../docs/design.md)
