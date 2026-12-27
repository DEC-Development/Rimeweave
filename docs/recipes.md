# 配方与工作台

使用 `@dec-development/rimeweave/recipe` 的 `defineRecipe` 注册配方。材料和产物可直接引用本项目的物品或方块定义，也可以填写物品 ID。材料还可以使用 `{ tag: "minecraft:planks" }` 这样的原生物品标签。用 `station` 指定工作台时，直接传入 `block` 返回的方块定义。

```ts
import { block } from "@dec-development/rimeweave/block";
import { defineRecipe } from "@dec-development/rimeweave/recipe";

const workshop = block("frost_workshop", {
  texture: "textures/block/workshop",
  craftingTable: { title: "Frost Workshop" },
});

const recipe = defineRecipe({
  id: "frost_crystal",
  kind: "shaped",
  station: workshop,
  pattern: [" I ", "IGI", " I "],
  key: { I: "minecraft:ice", G: "minecraft:amethyst_shard" },
  result: { item: "minecraft:packed_ice", count: 4 },
});
```

- `shaped` 和 `shapeless` 支持 3×3 有序及无序合成。省略 `station` 时使用普通工作台。
- `smelting`、`blasting`、`smoking` 和 `campfire` 使用对应的原生烹饪设备。
- `stonecutting` 使用切石机。
- `smithing` 使用锻造模板、基础物品和升级材料，继承游戏自身的锻造属性处理。

自定义工作台只匹配指定给它的配方。Java 使用原生合成格、配方匹配和结果槽；基岩及网易生成原生工作台标签与合成配方。Java 自定义工作台目前手动摆放配方，原版工作台配方书仍使用游戏原生解锁。国际基岩和网易烹饪配方使用游戏原生时间、经验及单件输出；网易锻造升级材料限定为下界合金锭。不同平台的原生标签名称仍需对应游戏版本。

[四端完整示例](../examples/workshop-data/src/main.mts)
