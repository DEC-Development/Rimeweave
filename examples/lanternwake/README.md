# 夜航鲸 · Lanternwake

用星潮罗盘把一头背着灯塔的浮空鲸引向夜空。模型、材质、星光和罗盘都在这个项目里。

[runtime 模式](rimeweave.json) · 配置目标 `bedrock`、`fabric`、`neoforge`

## 离线图鉴

在框架根目录运行 `node lib/cli.mts build wiki -p examples/lanternwake`，打开 `examples/lanternwake/dist/lanternwake-1.1.0-wiki.html`。可以拖动观察鲸身、选择浮游或俯冲动画、切换到模拟器并单步观察启航动作。完整的罗盘点亮逻辑请在游戏中验证。

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/lanternwake
```

产物位于 `examples/lanternwake/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/give @s lanternwake:compass
```

1. 站在开阔地，平视远处，手持罗盘按使用键。鲸会在前方约 11 格出现。夜间最容易辨认金色光点。
2. 分别瞄准两侧摆动的鳍按使用键，顺序不限。看见星光连到额前后换另一侧。隔着方块无法点亮目标。
3. 两侧都亮以后，瞄准鲸额前的金色菱形星核再按一次。鲸会奏响四个音、带着两道星光升空。它离场后可以再次召唤。

如果只收到空地提示，换到头顶和前方没有树叶、屋檐的地方。等待中的鲸在连续加载约两分钟后离场。

## 星神游龙

在开阔地执行 `/give @s lanternwake:dragon_pearl`，手持龙珠使用一次召唤，再次使用收回。游龙在召唤点上方沿立体八字飞两圈，约 32 秒后离场。站在侧面看交叉点，两次穿过的高度相差 8 格。

[游龙](src/dragon.mts) 的 `orbit` 只决定龙头位置。每条龙独立记录走过的路线，按模型的 20 像素关节间距依次定位后面 14 节。改航线时只需调整这个函数。改骨长时同步调整 [模型](assets/models/entity/star_dragon.geo.json) 的关节间距和 `spine.bind(self, 20 / 16)` 的长度参数，16 像素对应一格。

每个实体只绑定一次。每 tick 调用 `trail.follow(head)`，SDK 自动同步有变化的角度。第三个绑定参数控制关节位置容差，默认 1/32 格，传 0 可关闭近似。返回的 `points` 始终是原始轨迹目标，可用于生成粒子。

## 两人验证个人灯色

让一位玩家召唤鲸，另一位玩家站在旁边观察同一只鲸。召唤者看到偏冷的灯光，每点亮一侧鳍，灯光就变暖一些。旁观者一直看到默认灯色。起航时召唤者的颜色覆盖会清除。两人共享游戏进度和世界粒子，只有灯光材质按玩家变化。旧版基岩脚本环境缺少属性覆盖接口时，两人都看到默认灯色。

## 从哪里改

[罗盘与个人航次](src/main.mts) 通过 `whale.model.raycast` 找到当前命中的骨骼。对照[鲸的动作](src/whale.mts)、[星光效果](src/starlight.mts)和[模型](assets/models/entity/whale.geo.json)，可以看到每条光带的起点怎样随鳍移动。光带跟随模型里的 `west_light`、`east_light` 和 `crown_light` 三个挂点，调整模型块顺序不会改变挂点。
