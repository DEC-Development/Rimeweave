# 容器与库存

任意自定义方块都可以声明容器容量，库存按实体或方块位置访问。

```ts
import { block } from "@dec-development/rimeweave/block";
import { world } from "@dec-development/rimeweave/runtime";

const frostStorage = block("frost_storage", {
  texture: "textures/block/storage",
  container: { rows: 3, title: "Frost Storage" },
  onInteract(self) {
    const stack = self.inventory?.get(0);
    world.sendMessage(stack?.typeId ?? "Empty");
  },
});
```

[脚本熔炉](../examples/block-machinery/src/machines.mts) 使用 `inventory.has("minecraft:raw_iron")` 检查原料，等待 100 tick 后用 `inventory.take("minecraft:raw_iron")` 扣除一份。原料不足时不会扣除。`inventory.add("minecraft:iron_ingot")` 返回未能放入的数量，示例会在下次处理时重试存入产物。

未指定 `screen` 时，每行 9 槽，支持 1–6 行。指定自定义界面后，`rows` 决定储存区高度，`screen.slots` 的长度决定容量。例如[寒霜酿造台](../examples/container-ui/src/brewing.mts)使用三行空间放置五个槽位。

`getInventory` 和 `entity.inventory` 返回统一的 `Inventory`。`get` 获取物品快照及可用耐久数据，对本项目的物品定义 `shard`，可以用 `inventory.set(0, { item: shard, count: 2 })` 写入第一个槽位，也可以用 `inventory.add(shard, 2)` 自动寻找空位或合并堆叠。`transferTo(slot, target)` 转移原生堆栈，保留附魔、耐久及原生物品数据，返回实际转移数量。槽位索引从 0 开始。

## 平台与交互

Fabric 和 NeoForge 使用原生 `BlockEntity`、NBT 和菜单。网易规则模式使用 `netease_container` 和生成的原生容器界面，目前不支持通用 TS 运行时。

国际基岩版按构建目标选择库存实现。界面的布局和库存的存储方式可以分别选择。

| 构建目标 | 库存保存方式 | 玩家操作 |
| --- | --- | --- |
| 1.21.50、1.21.120、1.26.32 | 用游戏结构保存完整物品堆栈，方块本身接收交互和挖掘事件 | 未定义界面时点列表整组转移。定义格子界面后可选中、拆分、合并或交换物品 |
| 1.26.50、1.26.70、1.26.71 | 使用原生方块库存，1.26.50 需要开启对应实验 | 标准箱子使用原生界面。带 `render` 的动态容器默认保留 SDK 格子布局 |

设置 `container.screen` 后，可用 `onContainerChange(self, { slot, previous, current, player })` 监听槽位变化。空槽对应的物品快照可能为空，原生库存检测也可能拿不到操作者。配方逻辑应通过 `self.inventory` 读取当前库存，只在需要给操作者反馈时判断 `player` 是否存在。

[工作台与容器示例](../examples/workshop/src/main.mts) · [自定义布局与物品操作](container-ui.md)
