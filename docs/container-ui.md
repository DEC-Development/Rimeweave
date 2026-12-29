# 容器 UI 与动画

在 `block` 的 `container.screen` 上绑定界面。方块负责[库存和配方](containers.md)，界面用 `Slot` 指定可操作的位置，再用 HUD 里的 `Text`、`Rect`、`Image`、`Row`、`Column`、`Stack` 组件绘制文字、图标和进度条。

```ts
import { block } from "@dec-development/rimeweave/block";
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

export const storage = block("supply_cache", {
  texture: "textures/block/cache",
  container: { rows: 3, screen },
  onContainerChange(self, { slot, previous, current, player }) {
    // 普通 TS 回调，可查询物品类型、数量和操作者。
  },
});
```

## 槽位与容量

`Slot(index, x, y, label?)` 把库存索引映射到储存区内的坐标。`SlotGrid(rows, columns, offset, gap)` 批量生成连续索引。上面的示例在三行高的区域中放了 9 个槽位，第一行留给标题。

- 索引从 0 开始，必须连续且不重复。改变坐标时保留索引，配方仍能从原来的槽位取料。
- 储存区左上角为 `(0, 0)`，宽 162 逻辑像素，高 `rows × 18`。每格占 18 × 18，坐标必须是整数，槽位不能重叠或越界。
- 目标包含国际基岩版时，自定义界面使用 3 行或 6 行。6 行界面至少要有 28 个槽位。

使用 `defineContainerScreen({ slots: SlotGrid(3, 9) })` 即可得到标准小箱子布局。国际基岩旧版复用游戏自带的容器背景和槽位贴图，新版对标准布局直接打开原生容器屏幕。

## 寒霜酿造台

[寒霜酿造台](../examples/container-ui/src/brewing.mts) 用 `At` 定位组件，`Rect` 绘制管线，`Progress` 读取方块的 `ticks`，`When` 控制成品图标。用 `/give @s winter_container:frost_alembic` 获取方块，放置后按下表装料。

| 索引 | 位置 | 每批用量 |
| --- | --- | --- |
| 0 | 左上 | 1 份烈焰粉 |
| 1 | 上方居中 | 1 个紫水晶碎片 |
| 2、3、4 | 下方三个瓶位 | 至少使用一个瓶位。每个参与酿造的瓶位恰好放 1 个玻璃瓶 |

一批用时 100 个游戏刻，正常速度下约 5 秒。方块每 10 刻推进一次进度，槽位变化时也会重新检查配方。移走必需材料或改变参与酿造的瓶位会重置计时。完成后播放音效，药水直接出现在原来的瓶位。

`inventory.exchange(changes)` 按槽位校验并消耗配方材料。每项包含 `slot`、`consume`、可选的 `count` 和 `result`。设置了产物的槽位必须恰好耗尽输入。只要有一项不匹配，整批返回 `false`，物品留在原处。

## 基岩版格子操作

点选一叠物品，再点目标格即可移动或合并。两格物品不兼容时，只有选中整叠才能交换。再次点击来源格或关闭界面即可取消，选中的物品在确认移动前仍留在原格。

| 控件 | 操作 |
| --- | --- |
| `1` | 每次放 1 件，可连续点击不同目标格 |
| `1/2` | 取一半，奇数向上取整 |
| `−`、`+` | 每次减少或增加 1 件 |
| `All` | 选中整叠 |

例如，点选一叠 3 个玻璃瓶，按 `1`，再依次点击下方三个瓶位，就能一次装满。数量大于 1 时，数字独立显示在格子右下角。悬浮提示优先显示物品自定义名称，其次使用物品或方块定义中的 `name`，最后使用整理后的物品 ID。

## 在容器里读取方块数据

```ts
import { At, defineContainerScreen, Progress, Slot, Stack, Text } from "@dec-development/rimeweave/ui";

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

动态界面需要 `runtime` 模式。给上面的方块设置 `data: { ticks: 0 }`，在回调里修改 `self.data.ticks`。界面 `state` 的字段和默认值要与方块 `data` 中的对应字段一致。方块定义里的 `state` 则用于声明原生状态。`rw_screen_values` 由 SDK 保留。

布局在编译期固定。需要按条件显示组件时使用 `When` 或 `Visible`。每帧动态数据序列化后的 JSON 最多 512 个 UTF-16 码元。只需固定装饰时使用 `decoration`，不要和 `state`、`render` 混用。

### 基岩版的布局与更新时机

| `bedrockLayout` | 布局 | 什么时候看到新数据 |
| --- | --- | --- |
| 省略或 `"grid"` | 保留 `Slot`、`At` 坐标和装饰组件 | 打开界面或操作格子时读取方块状态与库存 |
| `"flow"` | 支持 DDUI 的目标使用客户端流式控件，按行排列槽位 | 每 2 个游戏刻检查状态，只更新有变化的控件。较早版本回到格子布局 |

**酿造台默认使用格子布局。** 保持界面打开且不操作时，方块仍在酿造，画面保留上一次读到的进度。听到完成音效后，操作格子或重新打开界面即可看到成品。SDK 不会用本地倒计时模拟进度，也不会为了更新状态定时关闭界面。

若需要在窗口打开期间自动更新，可在动态界面的 `defineContainerScreen` 中显式设置 `bedrockLayout: "flow"`。当前示例的 1.26.32、1.26.50、1.26.70、1.26.71 构建目标支持该模式。用 `Slot` 的第四个参数为槽位提供名称，客户端会自行排版。该模式不保留自由坐标和管线装饰。

模型展开贴图不适合作为平面图标。可在 `block` 设置 `inventoryIcon: "textures/item/frost_alembic"`，表单和预览器会使用这个图标，世界中的模型仍用 `texture`。

## 动画

`Animate` 的第一项为 game tick，后面的函数为并行轨道。20 tick 等于一秒。

- `FadeIn()`、`FadeOut()`、`Fade(from, to)` 控制透明度。
- `SlideIn(x, y)`、`SlideOut(x, y)`、`Slide(fromX, fromY, toX, toY)` 控制偏移。
- `EaseIn()`、`EaseOut()`、`EaseInOut()` 控制缓动。默认线性。
- `Loop()` 使动画循环。

同一个动画可以传给 HUD 或容器。容器装饰层播放动画，物品格保持固定位置，避免改变原生点击、拖拽与物品同步坐标。Java HUD 在显示时启动动画，国际基岩的持久 HUD 控件在游戏 UI 实例化时启动原生动画。

## 平台机制

Fabric 和 NeoForge 生成原生 Menu 与 Screen。服务器同步库存和动态数据，原生操作完成后发出槽位变化回调。

国际基岩版按目标版本选择库存实现。1.26.50 的原生方块库存依赖实验开关，1.26.70 和 1.26.71 使用正式接口。库存的保存方式、标准箱子的交互和 `player` 字段的可用性见[容器与库存](containers.md)。

网易 rules 模式使用原生自定义容器方块和专属屏幕。生成的 Python `Rules.containers` 提供 `subscribe(block_id, callback)`，由原生添加、移除事件调用。网易 rules 模式目前无法执行任意 TS 事件回调。

## 构建与实时预览

```powershell
node lib/cli.mts build bedrock --project examples/container-ui --minecraft 1.26.32
node lib/cli.mts build bedrock --project examples/container-ui
node lib/cli.mts build fabric --project examples/container-ui
node lib/cli.mts build neoforge --project examples/container-ui
node lib/cli.mts build netease --project examples/ui-data
node lib/cli.mts hud-preview --project examples/container-ui
```

第一条命令只构建 1.26.32。省略 `--minecraft` 时，编译器会按项目配置构建所有匹配版本，产物在 `examples/container-ui/dist/`。选择文件名中版本与客户端匹配的 `.mcaddon`。

预览器自动发现已注册的容器界面，修改 TS 源码后自动重新编译，Replay 按钮重播动画。选择酿造台，将 `ticks` 分别设为 `0`、`60`、`100`，即可检查空闲、进度条和成品图标。预览器展示 SDK 布局，游戏内的数据更新时机取决于上表中的模式。可用 `--vanilla-assets <原版资源包目录>` 让预览器直接读取本机 Bedrock 的原版容器贴图与像素字体。进入游戏后获取并放置 `winter_container:expedition_cache`，通过方块的正常交互打开对应版本的容器。
