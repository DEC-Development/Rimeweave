# 玩家事件与定时任务

进服、破坏方块和击杀生物都会经过同一个运行时。适合观察事件何时触发，以及监听器如何主动退订。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/runtime
```

产物位于 `examples/runtime/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/give @s minecraft:diamond_block
```

1. 进入世界，切换快捷栏并保持潜行。每 100 刻会看到等级和当前槽位，潜行时还会显示副手信息。
2. 放置钻石块，尝试破坏它，再对照普通石头。前置监听器会取消钻石块的破坏操作。支持后置事件的平台会广播已破坏方块的类型。
3. 击杀一只生物。若伤害来源能解析为玩家，脚本会记录击杀、增加 2 点经验并更新动作栏。

## 从哪里改

[主脚本](src/main.mts) 同时使用 `system.runInterval` 和 `events.system.tick.subscribe`。后者在第 100 刻调用 `stop()` 退订，所以一次性提示只出现一次。
