# 寒霜工坊与战斗结算

在专用工作台制作碎片，再用法杖测试范围伤害、暴击和抗性。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/workshop
```

产物位于 `examples/workshop/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/give @s winter_workshop:frost_table
/give @s minecraft:ice 4
/give @s minecraft:amethyst_shard
/give @s winter_workshop:frost_wand
/summon winter_workshop:frost_dummy ~ ~ ~3
```

1. 打开寒霜工作台。中间放紫水晶碎片，正上、正下、左、右各放 1 块冰，产出 4 个寒霜碎片。
2. 将 3 个寒霜碎片铺满顶行，中下两行的中间各放 1 根木棍，合成寒霜镐。
3. 站在假人 5 格内使用法杖。基础伤害 12，暴击率 25%，假人的寒霜抗性为 25%。旁边的村民会被前置回调排除。

法杖会命中范围内的其他有效目标，请在测试场使用。

## 从哪里改

[主脚本](src/main.mts) 把工作台、配方、容器和战斗监听串在一起。只想查看原生规则和配方时可对照[工坊数据示例](../workshop-data/README.md)。
