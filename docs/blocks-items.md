# 方块与物品

使用 `defineBlock` 和 `defineItem` 声明游戏内容。在入口模块导入声明即可注册。构建器生成各平台注册、模型、贴图索引和战利品数据，贴图统一放在项目的 `assets/textures/` 下。

```ts
import { defineBlock } from "@dec-development/rimeweave/block";
import { defineItem } from "@dec-development/rimeweave/item";
import { world } from "@dec-development/rimeweave/runtime";

export const frost = defineBlock({
  id: "frost",
  texture: "textures/block/frost",
  destroyTime: 1.5,
  light: 5,
  events: {
    beforeBreak(event) {
      if (event.block.y < 0) event.cancel();
    },
    onInteract({ player }) {
      world.sendMessage(player.name);
    },
  },
});

export const wand = defineItem({
  id: "wand",
  texture: "textures/item/wand",
  maxStackSize: 1,
  events: {
    onUseOnBlock({ block }) {
      world.sendMessage(block.typeId);
    },
  },
});
```

## 事件模型

定义中的回调只处理该 ID 的内容。全局监听通过 `events.block.interact.before`、`events.block.break.before`、`events.block.break.after` 和 `events.item.use.before`、`events.item.use.after` 订阅。事件携带类型化的玩家、物品堆叠、方块坐标等数据。

| 定义事件 | Fabric | NeoForge | Bedrock |
| --- | --- | --- | --- |
| 方块 `onPlace`、`onInteract` | ✓ | ✓ | ✓ |
| 方块 `beforeInteract`、`beforeBreak` | ✓ | ✓ | ✓ |
| 方块 `afterBreak` | ✓ | | ✓ |
| 物品 `beforeUse`、`onUse` | ✓ | ✓ | ✓ |
| 物品 `onConsume`、`onUseComplete`、`onEquip`、`onUnequip` | ✓ | ✓ | ✓ |
| 物品 `onUseOnBlock`、`onHitEntity`、`onMineBlock` | ✓ | ✓ | ✓ |

前置事件同步运行，可调用 `cancel()`。基岩原生前置事件处于受限执行阶段，应将世界修改放入后续 tick。原生方块与物品回调保存事件发生时的数据，并在脚本 tick 中执行，数据采用快照语义。Java 的全局使用前事件对应玩家尝试右键使用手中物品，使用后事件目前仅在基岩提供。三端共有事件可以直接订阅；针对平台独有事件时，可用 `supported` 判断可用性。对方块使用物品通过独立交互钩子处理。

方块声明会同时生成对应的物品和掉落表，普通物品可以配置堆叠上限、手持渲染和耐久上限。耐久的消耗规则取决于游戏中的物品行为。

网易目标使用独立的数据注册格式，可以在 rules 模式定义方块及物品。网易 TS 运行时和这些代码回调仍待接入。

完整示例位于 `examples/blocks-items`，使用 `node lib/cli.mts build --project examples/blocks-items` 构建。进入游戏后使用 `/give @s frost_content:frost_block` 和 `/give @s frost_content:frost_wand` 获取示例内容。

进阶的食物、计时使用、装备槽及模型声明见 [物品行为与模型](items.md)。
