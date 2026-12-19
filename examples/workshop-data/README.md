# 寒霜工坊的原生规则

[rules 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`netease`、`forge`、`levilamina` · [示例总览](../README.md)

从[配方与方块](src/main.mts)开始，再按需要查看[工具](src/tools.mts)、[远程武器](src/ranged-weapons.mts)和[状态效果](src/status.mts)。

在仓库根目录首次运行 `npm ci`。以下命令单独构建国际基岩版，删除 `bedrock` 可构建全部配置目标。产物位于 `examples/workshop-data/dist/`。

```sh
node lib/cli.mts build bedrock -p examples/workshop-data
```

## 进游戏试一试

首次进入会收到 3 颗寒霜莓。复测可直接取得材料。

```mcfunction
/give @s winter_workshop_data:frost_berry 3
/give @s winter_workshop_data:frost_table
/give @s minecraft:ice 4
/give @s minecraft:amethyst_shard
```

- 吃下寒霜莓可获得 200 刻寒霜急速，最多 3 层。网易的食物效果以整秒计时。
- 在寒霜工作台中央放紫水晶碎片，上下左右各放 1 块冰，可以得到 4 个寒霜碎片。
- 穿带 Frost Stride 的靴子可以提高移动速度。下表列出各端的附魔方法。

| 平台 | 操作 |
| --- | --- |
| Fabric、NeoForge | 手持靴子，执行 `/enchant @s winter_workshop_data:frost_stride 2` 后穿上。使用原生效果注册与 1.21.1 附魔数据。 |
| 网易 | 使用原生附魔命令。属性修改依赖 Python ModSDK 3.8 及以上版本。 |
| 国际基岩版 | 穿上不可堆叠的靴子，由玩家执行 `/scriptevent winter_workshop_data:enchant frost_stride 2 feet`，把等级改为 0 可移除。 |

需要 TypeScript 自定义状态回调和计算属性时，参考[运行时效果示例](../status/README.md)。
