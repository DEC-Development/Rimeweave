# 容器 UI 与动画

容器由方块注册并持有原生物品库存。UI 使用 HUD 中同一套 `Text`、`Rect`、`Image`、`Row`、`Column`、`Stack` 组件。

```ts
import { defineBlock } from "@dec-development/rimeweave/block";
import {
  defineContainerScreen, SlotGrid, Column, Text,
  Animate, FadeIn, SlideIn, EaseOut,
} from "@dec-development/rimeweave/ui";

const screen = defineContainerScreen({
  slots: SlotGrid(1, 9, [0, 18]),
  decoration: Column([
    Text("SUPPLIES", { width: 162, height: 16 }),
  ]),
  animation: Animate(12, FadeIn(), SlideIn(0, -4), EaseOut()),
});

export const storage = defineBlock({
  id: "supply_cache",
  texture: "textures/block/cache",
  container: { rows: 3, screen },
  events: {
    onContainerChange({ slot, previous, current, player }) {
      // 普通 TS 回调，可查询物品类型、数量和操作者。
    },
  },
});
```

`Slot(index, x, y)` 自由定位真实槽位。`SlotGrid(rows, columns, offset, gap)` 生成连续索引的网格。储存区宽度为 162 逻辑像素，行高为 18，定义的槽位数量就是库存容量。国际基岩的原生容器布局需要使用三行或六行，六行布局需要超过 27 个实际槽位。

## 动画

`Animate` 的第一项为 game tick，后面的函数为并行轨道。20 tick 等于一秒。

- `FadeIn()`、`FadeOut()`、`Fade(from, to)` 控制透明度。
- `SlideIn(x, y)`、`SlideOut(x, y)`、`Slide(fromX, fromY, toX, toY)` 控制偏移。
- `EaseIn()`、`EaseOut()`、`EaseInOut()` 控制缓动。默认线性。
- `Loop()` 使动画循环。

同一个动画可以传给 HUD 或容器。容器装饰层播放动画，物品格保持固定位置，避免改变原生点击、拖拽与物品同步坐标。Java HUD 在显示时启动动画，国际基岩的持久 HUD 控件在游戏 UI 实例化时启动原生动画。

## 平台机制

Fabric 和 NeoForge 生成原生 Menu 与 Screen，服务器同步库存，原生点击完成后发出槽位变化回调。国际基岩用具备真实库存的实体作为方块容器宿主，并按容器名称选择性修改原生胸箱 UI。槽位检测每两 tick 比较物品类型和数量，可能无法确定操作者，因此 `player` 是可选字段。

网易 rules 模式使用原生自定义容器方块和专属屏幕。生成的 Python `Rules.containers` 提供 `subscribe(block_id, callback)`，由原生添加、移除事件调用。网易 rules 模式目前无法执行任意 TS 事件回调。

## 构建与实时预览

```powershell
node lib/cli.mts build bedrock --project examples/container-ui
node lib/cli.mts build fabric --project examples/container-ui
node lib/cli.mts build neoforge --project examples/container-ui
node lib/cli.mts build netease --project examples/container-ui-data
node lib/cli.mts preview --project examples/container-ui
```

预览器自动发现已注册容器界面，修改 TS 源码后自动重新编译，Replay 按钮重播动画。进入游戏后获取并放置 `winter_container:expedition_cache`，国际基岩中点击方块顶部的容器交互区域。
