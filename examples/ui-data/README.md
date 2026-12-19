# 用规则显示远征面板

把 HUD 和容器布局编译进同一个规则项目，观察固定数据在两个界面中的呈现。

[rules 模式](rimeweave.json) · 配置目标 `netease`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/ui-data
```

产物位于 `examples/ui-data/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/give @s winter_ui_data:expedition_cache
```

1. 进入测试世界，等待 20 刻。HUD 应显示 `Expedition` 和固定能量值 72。
2. 放置并打开远征箱。布局声明了一排九个可见格，上方是 `EXPEDITION SUPPLIES`，下方是存取提示。检查入场淡入和向上滑动效果。
3. 需要有实际能量变化的版本时，打开[动态 HUD](../hud/README.md)。

## 从哪里改

[规则入口](src/main.mts) 引用相邻示例的[HUD 布局](../hud/src/overlay.mts)。单独复制项目时也要保留该文件或修改导入路径。[容器布局](src/screen.mts) 定义格子位置与动画。
