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

1. 与铜色训练守卫交互。第 10 刻，杖尖的晶体同时发出钟声和雪花。手臂与法杖的旋转会共同改变挂点位置。
2. 蓝甲哨兵会自动迎击 6 格内可见的僵尸、骷髅和蜘蛛。试试在夜间召唤一只僵尸。第 10 刻杖尖闪光，第 14 刻霜爆对范围内仍可见的敌人造成 4 点魔法伤害，附加 3 秒缓慢 II。直接与哨兵交互也可以演示施法。
3. 与紫甲霜卫交互，它会边举盾边蓄力，举盾第 4 刻获得 1 秒抗性提升 II。蓄力时攻击可打断它。生命首次降至一半或以下时触发狂暴，连续施法两次。
4. 切换第三人称，按下潜行键触发行礼。松开后再次潜行可重播。

## 从哪里改

[训练守卫](src/main.mts) 用 `self.model?.locator("staff_tip")` 读取杖尖的世界坐标。挂点在[共享模型配置](src/frost.mts)中绑定到 [crystal 骨骼](assets/models/entity/sentinel.geo.json)。[守卫决策](src/guards.mts) 组合[施法动作](src/frost.mts)与[粒子](src/particles.mts)。[玩家动作](src/player-animation.mts) 按潜行状态变化触发。
