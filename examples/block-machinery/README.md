# 寒霜机关与多方块门

信标的开合由手动开关与红石输入共同决定。模型、亮度、碰撞和选择范围随同一个状态变化。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/block-machinery
```

产物位于 `examples/block-machinery/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/give @s winter_machinery:beacon 2
/give @s minecraft:packed_ice
/give @s winter_machinery:frost_switch
/give @s winter_machinery:frost_furnace
/give @s winter_machinery:supply_cache
/give @s winter_machinery:frost_control
```

1. 沿 X 轴放两个信标，中间空一格。将中间空格下方一格换成浮冰。与信标交互，结构匹配时会显示 `Frost gate assembled!`。
2. 关闭手动开关，再用旁边的 `frost_switch` 供电。比较信标收起和展开时的高度、亮度与选择框。
3. 在寒霜炉放入粗铁，保留产出空间。等待约 100 刻，检查铁锭。打开补给箱查看随机物资。
4. 面朝正北或正南，分别点击控制方块的两半。世界坐标 X 较小的一侧充能，另一侧放电，范围为 0 到 15。

## 从哪里改

[信标和结构](src/main.mts) 使用 `gate.find`。查看[机器](src/machines.mts) 的延迟加工与战利品池，以及[控制方块](src/control-block.mts) 的局部射线与世界级历史记录。
