# 玩家与实体运行时

玩家拥有位置、生命、速度、数据、库存及常用脚本动作。通过 `world.getPlayers()` 获取在线玩家，或通过 `world.getPlayer(id)` 按 ID 获取玩家。前置事件的 `player` 是事件快照，物品和方块的普通脚本回调直接接收可操作的玩家对象。

```ts
import { defineItem } from "@dec-development/rimeweave/item";

defineItem({
  id: "travel_compass",
  texture: "textures/item/compass",
  onUse(self, player) {
    if (player.movement.sneaking) {
      if (player.equipment.swap("offhand", 8))
        player.actionBar("Swapped offhand and hotbar slot 9");
    } else {
      player.sendMessage("Level " + player.experience.level);
    }
  },
});
```

## 库存与装备

`player.inventory` 提供 36 个普通库存槽，其中 0–8 是快捷栏。装备槽通过 `player.equipment` 访问，槽名为 `mainhand`、`offhand`、`head`、`chest`、`legs`、`feet`。

| 方法 | 行为 |
| --- | --- |
| `get(slot)` | 读取装备快照，含物品 ID、数量和耐久 |
| `set(slot, stack)` | 创建新物品并设置装备，省略 stack 清空 |
| `swap(slot, inventorySlot)` | 交换装备与库存中的原生堆栈，保留附魔、耐久和自定义数据 |

设置或交换时平台可能拒绝无法放入装备槽的物品，返回 `false`。 `selectedSlot` 是可读写的快捷栏索引。普通库存的 `has`、`take`、`add`、`transferTo` 可用于配方、消费和奖励。

玩家可以使用 `player.run(task, { channel, interrupt })` 启动独立脚本任务。在任务中通过 `await self.waitTicks(n)` 按游戏刻等待。 `isBusy(channel)` 查询任务，`cancelAction(channel)` 取消指定任务。断开连接或运行时释放后停止等待。

## 游戏行为

- `gameMode` 可以读写 survival、creative、adventure、spectator。
- `experience` 包含当前等级、当前等级已获得经验点和升到下一级所需点数。 `addExperience(points)` 和 `addLevels(levels)` 接受整数，负数表示扣除。
- `movement` 提供服务端观察到的潜行、疾跑、游泳和着地状态。原始按键事件目前未统一。
- `rotation` 提供俯仰、偏航角度。 `lookAt(position)` 朝向指定世界坐标。所有实体都有这两个接口，原生 AI 可能在后续 tick 更新朝向。
- `tags`、`addTag(tag)` 和 `removeTag(tag)` 访问原生实体标签。结构化玩法状态使用 `data`。
- `actionBar(text)` 与 `title(text, options)` 使用游戏原生屏幕提示，标题可配置副标题、淡入、停留和淡出时长，单位为 tick。国际基岩的 HUD 也使用标题通道，需要同时展示时可将临时提示放在 action bar。

当前运行时支持 Fabric、NeoForge 和国际基岩。网易目标还没有统一 TypeScript 游戏运行时。参见 [基础脚本示例](../examples/runtime/src/main.mts) 和 [容器与库存](containers.md)。
