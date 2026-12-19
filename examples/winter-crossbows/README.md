# 冬诗弩示例

[rules 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`netease`、`forge`、`levilamina` · [示例总览](../README.md)

一份 [main.mts](src/main.mts) 同时定义重弩、日光弩和日光箭，使用冬诗原有的物品贴图。

在仓库根目录首次运行 `npm ci`。下列命令只构建国际基岩版，省略 `bedrock` 可构建全部配置目标。产物位于 `examples/winter-crossbows/dist/`。

```sh
node lib/cli.mts build bedrock -p examples/winter-crossbows
```

首次进入游戏时自动获得弩和两类箭矢。长按右键蓄力、松键装填，再次使用即可发射。重弩使用原版箭，日光弩兼容原版箭并优先消耗日光箭。把原版箭放在副手可优先使用它。

已有存档可用以下指令补领。

```mcfunction
/give @s winter_crossbows:iron_crossbow
/give @s winter_crossbows:sunlight_crossbow
/give @s winter_crossbows:sunlight_arrow 32
/give @s minecraft:arrow 32
```

| 物品 | 蓄力 | 耐久 |
| --- | --- | --- |
| 重弩 | 20 tick | 512 |
| 日光弩 | 30 tick | 1024 |

日光箭初始伤害 25，飞行期间每 tick 增长 25%，最多增长六次，命中后引燃 8 秒。拉弦四帧和装填贴图由统一的 `appearance` 配置编译。

该示例独立于冬诗其他系统，合成配方将钢锭替换为原版铁锭。冬诗阵营判定、范围伤害、开发者无限弹药变体和特化移动速度不包含在本示例中。各端铁砧材料修复和特殊原版附魔支持取决于原生接口。
