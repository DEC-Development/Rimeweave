# 寒霜装备与远程武器

从一次进食开始，试用蓄力、穿戴、耐久和弹药消耗。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/items
```

产物位于 `examples/items/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/give @s winter_items:frost_stew
/give @s winter_items:frost_focus
/give @s winter_items:frost_helmet
/give @s winter_items:frost_bow
/give @s winter_items:frost_arrow 16
/give @s winter_items:frost_crossbow
```

1. 吃炖菜，看开始和吃完两条消息。切换到聚能器，按住使用键 30 刻，观察完成回调。
2. 戴上再取下头盔，检查头部模型和装备槽消息。还可以将 `winter_items:frost_charm` 放到副手。
3. 用寒霜弓蓄力 20 刻后射向墙面，再用弩蓄力 25 刻、装填后发射。比较命中方块和生物的回调。
4. 用 `winter_items:frost_pickaxe` 挖矿。支持将工具放到副手时，把受损工具放到副手，主手使用 `winter_items:repair_wand`，最多修复 20 点。

## 从哪里改

[食物和装备](src/main.mts)、[工具与修复](src/tools.mts)、[远程武器](src/ranged-weapons.mts) 分开定义。`frost_ball` 和 `charged_ball` 分别示范直接投掷与蓄力投掷。
