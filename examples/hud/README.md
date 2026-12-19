# 远征能量 HUD

右上角的面板显示玩家名、能量数字和低能量警告。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/hud
```

产物位于 `examples/hud/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

进入世界即可观察。每 20 刻能量下降 2，低于 25 时显示警告，到 0 后下一轮恢复到 100。所有玩家共享示例的能量值，名字按各自玩家填入。

只调布局时，可在仓库根目录运行 `node lib/cli.mts hud-preview -p examples/hud`，打开终端打印的地址。

## 从哪里改

[面板布局](src/overlay.mts) 负责控件与样式。[运行逻辑](src/main.mts) 首次使用 `hud.show`，之后用 `hud.update`，离线后移除显示记录。
