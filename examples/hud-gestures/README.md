# 九宫格划线

用 `/give @s minecraft:prismarine_shard` 获得海晶碎片，手持碎片对普通方块（如石头）点使用打开星轨。切换快捷栏不会打开界面。按住下方的「按住查看提示」，文字会淡入并向上移动。松开后提示收起，轨迹保留。九个点从左到右、从上到下编号。

```
1 2 3
4 5 6
7 8 9
```

先试试从 4 划到 6，再向下到 9。应该能画出折线，提交后提示图案错误。再试着画 Z，依次经过 1、2、3、5、7、8、9。重复经过的点只记一次。

- Fabric 和 NeoForge 用鼠标拖动。网易用触摸或鼠标。松开后判定，再按下即可重画。
- 国际基岩需要同时启用资源包和行为包。按下第一点，滑过其他点，点「提交」。首点之后即使松开，悬停也可能继续连线。关闭后再次对方块使用碎片即可重试。仅用于本地解谜反馈。

[main.mts](src/main.mts) 决定谁在什么时候打开界面。把 `player.openScreen(lock)` 放进 `firstSeen` 或 `player.whenTagged` 回调，就可以改为初次进入时打开，或仅向满足条件的玩家展示。

[lock.mts](src/lock.mts) 用 `Column` 排列 `DragPath` 和 `Pressable`，用 `Animated` 控制提示动画。`dot` 根据选中状态返回普通或发光的 `Image`，也可以返回 `Text` 或组合布局。[贴图目录](assets/textures/ui/runes) 只保留这两张图片。连线由 `line` 指定颜色和宽度，构建时自动生成。`sequence` 只用于判定，直线经过的中点也要写入顺序。

在仓库根目录运行 `node lib/cli.mts build -p examples/hud-gestures` 构建四端，产物位于本项目的 `dist/`。
