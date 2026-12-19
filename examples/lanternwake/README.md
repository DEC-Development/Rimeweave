# 夜航鲸 · Lanternwake

用星潮罗盘把一头背着灯塔的浮空鲸引向夜空。模型、材质、星光和罗盘都在这个项目里。

[runtime 模式](rimeweave.json) · 配置目标 `bedrock`、`fabric`、`neoforge`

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

## 从哪里改

[罗盘与个人航次](src/main.mts) 通过 `whale.model.raycast` 找到当前命中的骨骼。对照[鲸的动作](src/whale.mts)、[星光效果](src/starlight.mts)和[模型](assets/models/entity/whale.geo.json)，可以看到每条光带的起点怎样随鳍移动。光带跟随模型里的 `west_light`、`east_light` 和 `crown_light` 三个挂点，调整模型块顺序不会改变挂点。
