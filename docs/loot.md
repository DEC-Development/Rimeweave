# 战利品

战利品表通过 `defineLootTable` 注册，构建器自动发现入口模块中的声明。实体和方块可直接引用注册对象，四端均使用游戏的原生战利品引擎进行抽取。

玩家可以通过 `player.giveLoot("gems")` 抽取下方注册的表。参数与 `defineLootTable` 的 `id` 相同，资源路径由框架生成。

```ts
import { defineLootTable } from "@dec-development/rimeweave/loot";
import { defineEntity } from "@dec-development/rimeweave/entity";

const gems = defineLootTable({
  id: "gems",
  pools: [{
    rolls: [1, 2],
    entries: [
      { item: "minecraft:amethyst_shard", count: [1, 4], weight: 5 },
      { item: "minecraft:diamond", weight: 1 },
      { empty: true, weight: 2 },
    ],
  }],
});

const drops = defineLootTable({
  id: "guardian_drops", context: "entity",
  pools: [{ entries: [{ item: "minecraft:iron_ingot", count: 2 }] }, {
    killedByPlayer: true, chance: 0.5,
    entries: [{ table: gems.id }],
  }],
});

defineEntity({ id: "guardian", health: 40, size: { width: 1, height: 1.5 }, loot: drops });
```

每个池独立执行指定次数的抽取，符合条件的条目按相对权重选择。`rolls` 和 `count` 可为整数或包含最小、最大值的二元组。`chance` 可作用于整池或单个条目。`table` 引用项目中另一张表，构建器验证引用是否存在、上下文是否兼容及是否发生循环。

表的上下文为 `generic`、`entity`、`block` 或 `chest`，默认 `generic`。`killedByPlayer` 只用于实体上下文。方块的 `loot` 属性优先于默认的 `dropsSelf`。未绑定的表也会生成到对应平台的 `rimeweave/<id>` 路径，可由原生战利品命令使用。通过 `container: { rows: 3, loot: supplies }` 绑定战利品容器，Java 在首次访问时生成内容，国际基岩在放置或首次访问时生成，填充标记随容器保存。网易容器战利品初始化、工具附魔条件和复杂 NBT 函数尚待接入。

Java 生成 `data/<namespace>/loot_table/`，基岩和网易生成行为包的 `loot_tables/`。实体和方块使用各自的原生掉落路径。见[冬地牢示例](../examples/dungeon/src/main.mts)。

参考 [基岩原生战利品表](https://learn.microsoft.com/en-us/minecraft/creator/documents/createloottable?view=minecraft-bedrock-stable) 和 [NeoForge 1.21.1 战利品表](https://github.com/neoforged/Documentation/blob/main/versioned_docs/version-1.21.1/resources/server/loottables/index.md)。
