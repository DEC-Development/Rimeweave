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
  onContainerChange(self, { slot, previous, current, player }) {
    // 普通 TS 回调，可查询物品类型、数量和操作者。
  },
});
```

`Slot(index, x, y)` 自由定位真实槽位。`SlotGrid(rows, columns, offset, gap)` 生成连续索引的网格。储存区宽度为 162 逻辑像素，行高为 18，定义的槽位数量就是库存容量。国际基岩的原生容器布局需要使用三行或六行，六行布局需要超过 27 个实际槽位。

使用 `defineContainerScreen({ slots: SlotGrid(3, 9) })` 即可得到标准小箱子布局。国际基岩旧版复用游戏自带的容器背景和槽位贴图，新版对标准布局直接打开原生容器屏幕。

## 寒霜酿造台

[酿造台示例](../examples/container-ui/src/brewing.mts) 用 `At` 布局、`Rect` 画管线、`Progress` 显示进度、`When` 控制成品提示。用 `/give @s winter_container:frost_alembic` 获取方块。左上放烈焰粉，中上放紫水晶碎片，下方三个瓶位各放一个玻璃瓶，至少放一个。方块在酿造时发光，每批约 5 秒，完成时播放音效。取走原料或改变参与酿造的瓶位会在下一次检查时重置计时。

`inventory.exchange(changes)` 按槽位校验并消耗配方材料。每项包含 `slot`、`consume`、可选的 `count` 和 `result`。设置了产物的槽位必须恰好耗尽输入。只要有一项不匹配，整批返回 `false`，物品留在原处。

基岩旧版的格子界面中，点一下选中物品，再点目标格可移动、合并或整组交换。选中多件物品后，用 `1` 连续逐个放置、`1/2` 取半、`−` 和 `+` 调整数量、`All` 选整组。再点原格或关闭界面可取消。旧版在点击 `Refresh` 或下一次物品操作时读取新状态，不会在酿造过程中强制关闭表单。

## 在容器里读取方块数据

```ts
const screen = defineContainerScreen({
  slots: [Slot(0, 0, 0)],
  state: { ticks: 0 },
  render({ ticks }) {
    return Stack([
      At(24, 6, Progress(ticks, { width: 90, max: 100 })),
      At(120, 4, Text(ticks + "%", { width: 36 })),
    ]);
  },
});
```

在同一方块的 `data` 中声明同名、同默认值的字段，在回调里修改 `self.data.ticks` 即可。预览器可以手动编辑这些字段。布局几何在编译期固定，条件分支用 `When` 或 `Visible`。动态内容每帧的 JSON 最多 512 个 UTF-16 单元。只需要固定装饰时仍可用 `decoration`。

Java 通过原生菜单同步数据。动态屏幕需要 runtime 模式。

基岩 26.30 起使用稳定版 DDUI。每次交互只创建一次 `CustomForm`，进度变化时仅写入有变化的 `Observable`。文本、进度和槽位按原生表单排布。给 `Slot(index, x, y, label)` 设置语义名称，方便识别燃料、原料和产物。26.70 起同一行最多并排三个按钮。原生表单没有自由坐标、矩形绘制和物品拖拽，像素布局预览不代表 DDUI 的实际排版。

在 Inventory 下拉框选择背包格，按下方按钮选中该堆，在 Amount 调整数量，再按目标槽。取回时先选槽位，再选背包格并按背包按钮。选中期间物品留在原处。26.50 起库存由原生方块持有，标准静态箱子保留原生界面。

模型展开贴图不适合作为平面图标。可在 `defineBlock` 设置 `inventoryIcon: "textures/item/frost_alembic"`，表单和预览器会使用这个图标，世界中的模型仍用 `texture`。

## 动画

`Animate` 的第一项为 game tick，后面的函数为并行轨道。20 tick 等于一秒。

- `FadeIn()`、`FadeOut()`、`Fade(from, to)` 控制透明度。
- `SlideIn(x, y)`、`SlideOut(x, y)`、`Slide(fromX, fromY, toX, toY)` 控制偏移。
- `EaseIn()`、`EaseOut()`、`EaseInOut()` 控制缓动。默认线性。
- `Loop()` 使动画循环。

同一个动画可以传给 HUD 或容器。容器装饰层播放动画，物品格保持固定位置，避免改变原生点击、拖拽与物品同步坐标。Java HUD 在显示时启动动画，国际基岩的持久 HUD 控件在游戏 UI 实例化时启动原生动画。

## 平台机制

Fabric 和 NeoForge 生成原生 Menu 与 Screen，服务器同步库存，原生点击完成后发出槽位变化回调。国际基岩 26.70 通过原生数据驱动方块容器提供库存操作，26.50 需要开启相应实验。旧版把 Script API 表单的按钮集合渲染成由 `ContainerScreen` 定义的物品格，并附加玩家背包和快捷栏，库存由游戏结构保存。未指定界面的旧版列表仍使用整组转移。新版桌面布局挂载在数据驱动容器屏幕上，该资源接口随游戏版本变化。新版槽位检测可能无法确定操作者，因此 `player` 是可选字段。

网易 rules 模式使用原生自定义容器方块和专属屏幕。生成的 Python `Rules.containers` 提供 `subscribe(block_id, callback)`，由原生添加、移除事件调用。网易 rules 模式目前无法执行任意 TS 事件回调。

## 构建与实时预览

```powershell
node lib/cli.mts build bedrock --project examples/container-ui
node lib/cli.mts build fabric --project examples/container-ui
node lib/cli.mts build neoforge --project examples/container-ui
node lib/cli.mts build netease --project examples/ui-data
node lib/cli.mts hud-preview --project examples/container-ui
```

预览器自动发现已注册容器界面，修改 TS 源码后自动重新编译，Replay 按钮重播动画。可用 `--vanilla-assets <原版资源包目录>` 让预览器直接读取本机 Bedrock 的原版容器贴图与像素字体。进入游戏后获取并放置 `winter_container:expedition_cache`，通过方块的正常交互打开对应版本的容器。
