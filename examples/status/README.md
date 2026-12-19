# 属性、效果与附魔

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina` · [示例总览](../README.md)

[主脚本](src/main.mts) 将专注值、寒霜急速和剑上的附魔连在一起。首次在仓库根目录运行 `npm ci`，再构建基岩版。输出在 `examples/status/dist/`。

```sh
node lib/cli.mts build bedrock -p examples/status
```

## 进游戏试一试

```mcfunction
/give @s status_demo:frost_rune
/give @s status_demo:frost_blade
```

1. 连续使用符文，观察寒霜急速叠到 3 层。每层增加 5 点专注并提供移动速度加成。停止使用约 200 刻后，检查效果消失和属性回落。
2. 主手拿寒霜剑，按使用键附上 Frost Edge II。近战击中生物可获得两层寒霜急速。
3. 换下剑，观察装备带来的专注加成移除。把剑转交给另一名玩家，附魔随物品保留。

Java 目标会注册原生效果与附魔。国际基岩版将托管附魔写入物品动态属性并在物品描述里展示。专注值由 Rimeweave 存储和计算。对照[工坊的声明式效果](../workshop-data/src/status.mts)查看无需自定义回调的版本。
