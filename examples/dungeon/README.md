# 遗物掉落与生物决策

把守卫、幽灵和召唤师放在同一个测试场，观察目标选择、互斥行为和掉落条件。

[rules 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`netease`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/dungeon
```

产物位于 `examples/dungeon/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/give @s winter_dungeon:relic 5
/summon winter_dungeon:guardian ~ ~ ~4
/summon winter_dungeon:wraith ~ ~ ~8
/summon winter_dungeon:herdwisp ~ ~ ~2
```

1. 在生存模式破坏数个遗物。宝石池可能抽空，金锭另有 20% 掉落机会。
2. 让守卫遇到幽灵。守卫血量不低于 12 时会尝试跳扑和近战。击败守卫可观察铁锭与玩家击杀限定的额外宝石抽取。
3. 用胡萝卜或甜菜引诱 `herdwisp`。对比它受到攻击或遇到狼时的反应。
4. 在隔离的生存测试场召唤 `winter_dungeon:summoner`。它选中玩家后尝试召唤两只幽灵，冷却 100 刻，16 格内设有数量上限。

## 从哪里改

想给六种生物一起换贴图，修改 [behaviors.mts](src/behaviors.mts) 中的 `frostlingAppearance.client.texture`。六个 `entity(id, options)` 定义通过 `base: frostlingAppearance` 共用模型、贴图和默认体型，各自设置生命值和行为。体型不同的生物直接覆盖 `size`。这个[只读模板](../../docs/game-objects.md#共同的定义)不会注册额外的实体。

[遗物与召唤](src/main.mts) 共用一个宝石池。[行为定义](src/behaviors.mts) 还包含 `sentinel` 的低血量避战和 `nightwatch` 的昼夜切换。
