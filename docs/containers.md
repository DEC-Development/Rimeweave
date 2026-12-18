# 容器与库存

任意自定义方块都可以声明容器容量，库存按实体或方块位置访问。

```ts
import { defineBlock } from "@dec-development/rimeweave/block";
import { world } from "@dec-development/rimeweave/runtime";

const frostStorage = defineBlock({
  id: "frost_storage",
  texture: "textures/block/storage",
  container: { rows: 3, title: "Frost Storage" },
  events: {
    onInteract({ player, block }) {
      const owner = world.getEntity(player.id);
      const storage = owner?.dimension.getInventory(block);
      const stack = storage?.get(0);
      world.sendMessage(stack?.typeId ?? "Empty");
    },
  },
});
```

每行 9 槽，支持 1–6 行。`getInventory` 和 `entity.inventory` 返回统一的 `Inventory`。`get` 获取物品快照及可用耐久数据，`set` / `add` 根据物品 ID 与数量建立新物品。`transferTo(slot, target)` 转移原生堆栈，保留附魔、耐久及原生物品数据，返回实际转移数量。槽位索引从 0 开始。

Fabric 和 NeoForge 使用原生 `BlockEntity`、NBT 以及通用箱子菜单。国际基岩 1.21.50 尚无自定义方块的原生容器组件，使用持久化原生实体库存与 Script API 表单，直接交换、存入、取出原生堆栈。破坏时掉落库存，加载后通过同一位置的库存实体恢复。网易使用 `netease_container` 及生成的原生容器 UI。

基岩表单目前使用整组物品存取和交换，原生箱子式拖拽与漏斗自动化仍有待扩展。原版容器的脚本访问以及自定义库存 API 支持 Java 与国际基岩运行时；网易的通用 TS 运行时仍待接入。

[工作台与容器示例](../examples/workshop/src/main.mts)
