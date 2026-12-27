# 用脚本定义方块和物品

把资源、数据和操作写在同一个定义里。编译器从入口的静态导入中发现定义，游戏运行时才调用脚本。下列示例使用 runtime 模式。

## 交互时切换模型

```ts
import { block } from "@dec-development/rimeweave/block";

export const beacon = block("beacon", {
  texture: "textures/block/frost",
  data: { opened: false },
  render(self) {
    return self.data.opened
      ? { model: { geometry: "models/block/open.geo.json" }, light: 12 }
      : { model: { geometry: "models/block/closed.geo.json" } };
  },
  onInteract(self, player) {
    self.data.opened = !self.data.opened;
    player.sendMessage(self.data.opened ? "已打开" : "已关闭");
  },
});
```

每个坐标独立保存 `data`。默认值决定字段名和类型，允许布尔值、有限数字和字符串。放置和字段变化时会更新外观。用 `if`、`switch` 或三元表达式返回静态对象，编译器收集所有返回值，生成 Java 方块状态和基岩排列。可以选择模型、贴图、亮度、碰撞箱、选择框和红石输出。模型路径相对于共享资源目录，几何模型的底部位于 y=0，横向以方块中心为原点。

需要持续观察红石时，在定义上写 `onTick(self)` 并读取 `self.redstonePower`。默认每 tick 触发一次，`tickInterval` 可以调整间隔。随机刻使用 `onRandomTick`。参见[带多方块检测的信标](../examples/block-machinery/src/main.mts)。

## 用原生状态做一盏延时灯

用 `state` 列出亮度档位，首项 `0` 表示初始熄灭。每次交互都把灯调到最亮，之后每 20 个游戏刻降低一档，直到熄灭。

```ts
import { block } from "@dec-development/rimeweave/block";

export const timerLamp = block("timer_lamp", {
  name: "延时灯",
  texture: "textures/block/frost",
  state: { level: [0, 1, 2, 3] },
  render(self) {
    return { light: self.state.level * 5 };
  },
  variants: [
    { when: self => self.state.level > 0, texture: "textures/block/crystal" },
  ],
  onInteract(self) {
    self.state.level = 3;
  },
  tickInterval: 20,
  onTick(self) {
    if (self.state.level > 0) self.state.level--;
  },
});
```

构建时，`render` 根据档位算出亮度，`when` 谓词让三个亮灯档位共用晶体贴图。熄灭时恢复基础贴图。两处都只读 `self.state`，事件回调可以写入 `state` 列出的值。更多示例见[从状态计算外观](game-objects.md#从状态计算外观)。

## 瞄准和施法

```ts
import { item } from "@dec-development/rimeweave/item";

export const wand = item("frost_wand", {
  texture: "textures/item/wand",
  durability: 500,
  cooldown: 20,
  data: { casts: 0 },
  onUse(self, player) {
    const hit = player.raycast(20);
    if (!hit) return;
    for (const target of hit.nearbyEntities(3, { exclude: [player] })) {
      target.damage(4, { source: player, cause: "magic" });
    }
    self.data.casts++;
    self.damage(1);
  },
});
```

射线从眼睛出发，取最近的实体或方块。命中点、实体、玩家、方块和手持物品都可调用 `nearbyEntities`、`emit` 和 `playSound`。例如用 `self.playSound("minecraft:random.orb")` 在施法时播放声音。

物品的 `data` 跟随单件物品保存，自动限制堆叠数量为 1。手持回调 `onUse`、`onUseOnBlock`、`onHitEntity`、`onMineBlock` 接收物品、玩家、事件。用第三个参数解构 `block` 或 `target` 等事件快照。操作数据或耐久时会重新核对当前手中的物品。食用、装备变化、蓄力和耐久通知的第一个参数是物品快照，第二个参数仍是可直接操作的玩家。

完整实现见[冰霜法杖](../examples/blocks-items/src/combat.mts)，在游戏中用 `/give @s frost_content:frost_staff` 取得。

## 等待与复用

在方块和手持物品回调中可以直接 `await self.waitTicks(10)`。需要复用时，把同一段逻辑传给多个对象的 `run`。

```ts
import { action } from "@dec-development/rimeweave/runtime";

const pulse = action(async self => {
  self.emit("winter:frost");
  await self.waitTicks(10);
  self.emit("winter:frost");
});
```

注册粒子后，在回调中调用 `self.run(pulse)` 或 `player.run(pulse)`。同一对象有脚本运行时 `busy` 为真。默认使用 main 通道，同一通道再次启动返回 `false`。传入 `{ channel: "cast", interrupt: true }` 可让不同脚本独立进行。用 `cancelAction(channel)` 结束指定通道，或 `cancelActions()` 结束全部脚本。等待按游戏 tick 计时，宿主失效或运行时释放时停止。需要保存的进度写入数据，等待本身不会跨存档恢复。

## 回调与平台

`onPlace(self, previousTypeId)` 接收放置前的方块 ID。`onContainerChange(self, event)` 提供槽位变化。前置回调只接收事件并同步调用 `event.cancel()`。破坏后的 `afterBreak(event)` 读取快照。全局事件用 `events.block` 和 `events.item`，其参数是快照。

| 定义事件 | Fabric | NeoForge | Bedrock |
| --- | --- | --- | --- |
| 方块 `onPlace`、`onInteract` | ✓ | ✓ | ✓ |
| 方块 `onTick`、`onRandomTick` | ✓ | ✓ | ✓ |
| 方块 `beforeInteract`、`beforeBreak` | ✓ | ✓ | ✓ |
| 方块 `afterBreak` | ✓ | | ✓ |
| 物品 `beforeUse`、`onUse` | ✓ | ✓ | ✓ |
| 物品 `onConsume`、`onUseComplete`、`onEquip`、`onUnequip` | ✓ | ✓ | ✓ |
| 物品 `onUseOnBlock`、`onHitEntity`、`onMineBlock` | ✓ | ✓ | ✓ |

基岩前置事件处于受限执行阶段，世界修改应放在后续 tick。网易目标支持 rules 模式的静态注册，暂不执行这些脚本。方块会同时生成对应物品和掉落表。

继续阅读[容器与库存](containers.md)、[物品行为与模型](items.md)、[战利品系统](loot.md)和[多方块示例](../examples/block-machinery/src/main.mts)。运行 `node lib/cli.mts build bedrock --project examples/blocks-items` 可构建交互示例。
