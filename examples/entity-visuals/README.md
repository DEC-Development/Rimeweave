# 守卫动作、材质与骨骼命中

从简单挥臂到多阶段 Boss，观察同一套动作怎样驱动渲染和服务端逻辑。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/entity-visuals
```

产物位于 `examples/entity-visuals/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/summon winter_visuals:training_guard ~ ~ ~3
/summon winter_visuals:sentinel ~ ~ ~5
/summon winter_visuals:frost_guardian ~ ~ ~8
```

1. 交互训练守卫。在挥臂第 10 刻，脚本读取手臂模型块的世界坐标，在该位置播放钟音。
2. 交互普通哨兵触发施法。观察法杖末端的粒子和发光层。
3. 交互霜卫 Boss，观察蓄力与护盾并行。在蓄力阶段攻击会打断它，生命不高于 100 时受击会首次转入狂暴连招。
4. 切换第三人称，按下潜行键触发行礼。松开后再次潜行可重播。

## 从哪里改

[训练守卫](src/main.mts) 从 `self.model` 取当前姿态。[守卫决策](src/guards.mts) 组合[施法动作](src/frost.mts)与[粒子](src/particles.mts)。[玩家动作](src/player-animation.mts) 按潜行状态变化触发。
