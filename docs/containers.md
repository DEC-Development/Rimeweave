# 容器与库存

任意自定义方块都可以声明容器容量，库存按实体或方块位置访问。

```ts
import { defineBlock } from "@dec-development/rimeweave/block";
import { world } from "@dec-development/rimeweave/runtime";

const frostStorage = defineBlock({
  id: "frost_storage",
  texture: "textures/block/storage",
  container: { rows: 3, title: "Frost Storage" },
  onInteract(block, player) {
    const stack = block.inventory?.get(0);
    world.sendMessage(stack?.typeId ?? "Empty");
  },
});
```

[脚本熔炉](../examples/block-machinery/src/machines.mts) 使用 `inventory.has(id, count)` 检查原料，等待 100 tick 后用 `take(id, count)` 一次扣除。原料不足时不会扣除。调用 `add(id, count)` 会返回未能放入的数量，示例会在下次处理时重试存入产物。

每行 9 槽，支持 1–6 行。`getInventory` 和 `entity.inventory` 返回统一的 `Inventory`。`get` 获取物品快照及可用耐久数据，`set` / `add` 根据物品 ID 与数量建立新物品。`transferTo(slot, target)` 转移原生堆栈，保留附魔、耐久及原生物品数据，返回实际转移数量。槽位索引从 0 开始。

Fabric 和 NeoForge 使用原生 `BlockEntity`、NBT 以及通用箱子菜单。旧版国际基岩使用 Script API 表单操作物品，并通过原生结构保存机制持久化完整物品堆栈。方块本身接收点击和挖掘事件，破坏后掉落库存。网易使用 `netease_container` 及生成的原生容器 UI。

基岩 26.50 起提供自定义方块容器实验能力，26.70 起正式开放。编译器按目标版本选择结构库存或原生方块库存，旧版表单使用点击转移整个物品堆栈，新版使用游戏原生容器。原版容器的脚本访问以及自定义库存 API 支持 Java 与国际基岩运行时；网易的通用 TS 运行时仍待接入。

[工作台与容器示例](../examples/workshop/src/main.mts)
