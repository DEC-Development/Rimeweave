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

和平模式也能测。基岩版创造栏里，橙色蛋是铜甲训练守卫，蓝色蛋是冰霜哨兵，紫金色蛋是霜卫。先把橙色和蓝色的守卫放在相距约 4 格的空地，准星对准守卫时，快捷栏上方会显示操作提示。也可站定后依次执行下面两条命令。

```mcfunction
/summon winter_visuals:training_guard ~-2 ~ ~3
/summon winter_visuals:sentinel ~2 ~ ~3
```

空手对蓝甲按使用键，观察霜环、命中数和铜甲的挥杖回应。铜甲不会受到伤害，也不会引发自动攻击。用两格高的实心墙隔开两者再试，应该显示未命中。霜环只标示施法半径，实际命中会检查遮挡。

想看举盾和打断，再单独召唤紫甲霜卫。

```mcfunction
/summon winter_visuals:frost_guardian ~ ~ ~3
```

1. 与铜色训练守卫交互。第 10 刻，杖尖的晶体同时发出钟声和雪花。手臂与法杖的旋转会共同改变挂点位置。
2. 蓝甲哨兵会自动迎击 6 格内可见的僵尸、骷髅和蜘蛛。试试在夜间召唤一只僵尸。第 10 刻杖尖闪光，第 14 刻霜爆对范围内仍可见的敌人造成 4 点魔法伤害，附加 3 秒缓慢 II。直接与哨兵交互也可以演示施法。
3. 与紫甲霜卫交互，它会边举盾边蓄力，举盾第 4 刻获得 1 秒抗性提升 II。蓄力时攻击可打断它。生命首次降至一半或以下时触发狂暴，连续施法两次。
4. 切换第三人称，按下潜行键触发行礼。松开后再次潜行可重播。

## 看程序化步态

观察蓝甲或紫甲巡逻时的侧面。两脚轮流抬起，膝盖向前弯，脚底在完整步幅时保持水平。[行走片段](src/frost.mts)提供脚踝目标，`motion.ik` 从模型的髋、膝、踝三个旋转中心求出角度。这里展示的是平地步态，不包含地形探测。

## 从哪里改

[训练守卫](src/main.mts) 用 `self.model?.locator("staff_tip")` 读取杖尖的世界坐标。挂点在[共享模型配置](src/frost.mts)中绑定到 [crystal 骨骼](assets/models/entity/sentinel.geo.json)。[守卫决策](src/guards.mts) 组合[施法动作](src/frost.mts)与[粒子](src/particles.mts)。[玩家动作](src/player-animation.mts) 按潜行状态变化触发。
