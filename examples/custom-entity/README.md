# 霜灵、侦察兵与坐骑

分别体验普通事件回调、带持续时间的动作、自定义移动目标和骑乘。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/custom-entity
```

产物位于 `examples/custom-entity/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/summon custom_entity:listener ~ ~ ~3
/summon custom_entity:frostling ~ ~ ~5
/summon custom_entity:scout ~ ~ ~7
/summon custom_entity:mount ~ ~ ~2
```

- 空手与 `listener` 交互，再轻击一次。聊天栏会显示两类事件。
- 攻击 `frostling`，观察受惊动作。60 刻后恢复，状态切换次数写在每只霜灵自己的数据中。
- 站在距 `scout` 2 至 10 格之间，观察它主动接近。一次追踪最多持续 20 刻，停止时清除水平速度。
- 对 `mount` 使用交互键，检查座位位置和移动控制。

## 从哪里改

按复杂度阅读[监听器](src/listener.mts)、[霜灵动作](src/entities.mts)和[移动目标与坐骑](src/goals.mts)。`ai.custom` 的 `create` 为每只生物独立保存目标和计时。
