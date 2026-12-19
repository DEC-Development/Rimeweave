# 寒霜方块、施法和回溯

用同一套脚本接口处理方块交互、物品使用、射线命中和短距离回溯。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/blocks-items
```

产物位于 `examples/blocks-items/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/give @s frost_content:frost_block
/give @s frost_content:frost_wand
/give @s frost_content:frost_staff
/give @s frost_content:recall_wand
```

1. 在 Y ≥ 0 的位置放置寒霜方块，空手交互查看消息。Y < 0 时脚本会拦截交互和破坏。
2. 用 `frost_wand` 对空气和方块分别使用，再攻击实体，比较不同回调的消息。
3. 让生物靠近目标方块，瞄准方块使用 `frost_staff`。命中点 3 格内的有效目标会受伤、减速并被击退。
4. 站在平地使用 `recall_wand`，立刻跑开。60 刻后观察位置、朝向和速度恢复。

## 从哪里改

[基础事件](src/main.mts) 也注册了全局雪球限制，手里超过 8 个雪球时会取消使用。[战斗与回溯](src/combat.mts) 展示 `player.motion.capture()`、`restore()` 和飞行生物。
