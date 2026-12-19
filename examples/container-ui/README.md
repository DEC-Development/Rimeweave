# 远征箱与寒霜酿造台

试用标准三排容器，以及由槽位、文字、管线和进度条组成的五槽酿造台。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/container-ui
```

产物位于 `examples/container-ui/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/give @s winter_container:expedition_cache
/give @s winter_container:frost_alembic
/give @s minecraft:blaze_powder
/give @s minecraft:amethyst_shard
/give @s minecraft:glass_bottle 3
```

1. 放置远征箱，存取物品，观察槽位序号和前后数量。
2. 放置酿造台，左上放烈焰粉，中上放紫水晶碎片。下排每个参与酿造的槽位只放 **1 个玻璃瓶**，可放 1 至 3 瓶。
3. 等约 100 刻。每批消耗一份燃料和一份碎片，完成时播放声音。喝下成品会获得 600 刻速度效果。

改变参与的瓶槽会重置进度。基岩版默认格子布局在静置时保留上次读取的进度，操作格子或重新打开后可见成品。各版本的拖动与更新差异见[容器说明](../../docs/container-ui.md)。

## 从哪里改

[酿造台](src/brewing.mts) 将 `render`、批次校验和 `inventory.exchange` 放在一起。[箱子布局](src/screen.mts) 配合[容器事件](src/main.mts) 使用。
