# HUD 与实时预览

Rimeweave 的 HUD 是类型化的声明式叠加界面，组件布局和玩家状态分别表达。将 HUD 声明导入入口即可生成对应平台的资源和渲染入口。

```ts
import { defineHud, Preview, Column, Row, Text, Progress, When } from "@dec-development/rimeweave/ui";
import { hud, world } from "@dec-development/rimeweave/runtime";

function EnergyBar(energy: number, max: number) {
  const ratio = energy / max;
  return Column([
    Row([
      Text("Energy", { width: 100 }),
      Text(`${energy} / ${max}`, { width: 48, align: "right" }),
    ], { gap: 4 }),
    Progress(ratio, { width: 152, height: 7 }),
    When(ratio < 0.25, Text("Low energy", { width: 152 })),
  ], { gap: 4, padding: 8, background: "#102332df" });
}

export const EnergyPreview = Preview((state: { energy: number; max: number }) => {
  return EnergyBar(state.energy, state.max);
});

const definition = defineHud({
  id: "energy",
  anchor: "top_left",
  offset: [12, 12],
  state: { energy: 72, max: 100 },
  render: EnergyPreview,
});
for (const player of world.getPlayers()) {
  hud.show(player, definition);
  hud.update(player, definition, { energy: 60 });
}
```

普通 TS 函数就是可复用组件，`render(state)` 可以进行计算、字符串拼接、函数调用和状态判断。组件包括 `Row`、`Column`、`Stack`、`Rect`、`Text`、`Image`、`Progress`，容器可按子组件自动计算尺寸。使用 `When` 切换条件分支、`Visible` 控制显示，`List(items, capacity, render)` 分配有限数量的列表位置。状态支持嵌套 JSON 对象和数组。

跨平台 HUD 在构建时拥有固定的几何布局。状态可改变文字、进度与显示分支，`When` 和 `List` 保留所需的布局位置。任意改变控件数量、位置、贴图或颜色的 render 在当前跨平台实现中会被检查拒绝，因此动态样式可以通过 `When` 组合不同的组件。规则和预览使用同一检查。render 应为纯函数，不访问游戏运行时；游戏逻辑在调用 `show` 或 `update` 时提供状态。

组件宽高采用逻辑像素，颜色支持 RGB 或 RGBA 十六进制格式，贴图保存在共享 `assets/textures/`。每个玩家同时显示一个 SDK HUD，`show` 初始化，`update` 局部修改，`hide` 隐藏。进度条统一量化为 20 级。

## 指针和手势

为 `defineHud` 添加纯函数 `onPointer(state, event)`，返回下一帧状态。坐标原点在 HUD 左上角，向右和向下为正。按下、移动、松开分别是带有 `x`、`y` 的 `down`、`move`、`up`，取消为 `{ type: "cancel" }`。未按下时也可收到移动事件，用来显示悬停。回调和渲染函数都要能脱离游戏执行。

例如下面的进度条可以拖动。预览器自动将鼠标和触屏位置换算到 HUD 坐标，指针移出控件仍可松开。按 Esc 或失去焦点取消拖动。

```ts
import { createLookPointer, defineHud, Preview, Progress } from "@dec-development/rimeweave/ui";

const VolumeBar = Preview(({ value }: { value: number }) =>
  Progress(value, { width: 100, height: 14 }),
);

export const volume = defineHud({
  id: "volume",
  anchor: "center",
  state: { value: 0.5, dragging: false },
  render: VolumeBar,
  onPointer(state, event) {
    if (event.type === "cancel") return { ...state, dragging: false };
    if (event.type !== "down" && !state.dragging) return state;
    return { value: Math.max(0, Math.min(1, event.x / 100)), dragging: event.type !== "up" };
  },
});
```

游戏中先调用 `hud.show(player, volume)`。为每位玩家各创建一个 `const cursor = createLookPointer({ width: 100, height: 14 })`，在每 tick 采样，默认视角每变化一度移动两个逻辑像素。

```ts
const event = cursor(player.rotation, player.movement.sneaking);
if (event) {
  const state = hud.pointer(player, volume, event);
  if (event.type === "up") player.sendMessage(String(state.value));
}
```

`hud.pointer` 接受任意来源的逻辑坐标，返回该玩家更新后的状态。基岩普通 HUD 使用视角模拟光标，不能直接读取屏幕触点。切换界面前可发送 `cancel` 来清除未提交的输入。

## 在三种界面中复用组件

HUD、独立界面和容器都用 `render` 返回组件树。把布局、视觉状态和动画写在同一个 TypeScript 函数里。下面的徽章可以直接放到三种界面中。

```ts
import {
  animate, component, defineHud, defineScreen, defineContainerScreen, Slot, Text,
} from "@dec-development/rimeweave/ui";

const Badge = component((label: string) =>
  animate(Text(label, { width: 96, height: 14 }), {
    duration: 6,
    easing: "easeOut",
    opacity: [0, 1],
    offset: [[0, 3], [0, 0]],
  }),
);

const status = defineHud({
  id: "status", anchor: "top_left",
  state: { label: "就绪" },
  render: ({ label }) => Badge(label),
});
const info = defineScreen({
  id: "info", title: "工作台",
  render: () => Badge("选择配方"),
});
const station = defineContainerScreen({
  slots: [Slot(0, 0, 18)],
  render: () => Badge("放入材料"),
});
```

- `animate(组件, 动画)` 随控件播放。编译器把透明度、位移和循环交给客户端处理。容器槽位与装饰分开，移动装饰不会移动物品的点击区域。
- `animate(数值, { duration, easing, delay })` 用于有持续数据更新的运行时 HUD 和容器。新目标从当前可见值继续，`delay` 可以写成 `(from, to) => from - to > 0.5 ? 20 : 0`。各玩家或方块独立计时。
- 独立界面在构建时生成布局，按压等状态由客户端切换。容器省略 `state` 时也生成静态布局。需要数据绑定时，提供与方块数据一致的初值。基岩旧版表单只能在收到新表单时读取新值，已打开的界面仍可播放本地动画。网易规则模式不运行持续的 TS 回调。

可直接查看 [Reveal](../examples/shared/reveal.mts) 在 [能量条](../examples/hud/src/overlay.mts)、[九宫格按压提示](../examples/hud-gestures/src/lock.mts)、[酿造进度](../examples/container-ui/src/brewing.mts) 和 [储物箱](../examples/ui-data/src/screen.mts) 中的用法。

## 带状态的玩家组件

用 `definePlayerHud` 把玩法读数和组件写在同一个函数里。只需调用一次 `hud.mount`。返回的函数可以卸载界面并释放状态。

```ts
import { hud } from "@dec-development/rimeweave/runtime";
import {
  animate, Clip, component, definePlayerHud, Rect,
} from "@dec-development/rimeweave/ui";

const Bar = component((fraction: number) => {
  const visible = animate(fraction, { duration: 6, easing: "outCirc" });
  return Clip(visible, Rect("#e96585", 96, 6));
});

const vitals = definePlayerHud({
  id: "vitals",
  anchor: "top_left",
  preview: { hp: 16, max: 20 },
  render(player) {
    const hp = player.health ?? 0;
    const max = player.maxHealth ?? 20;
    return Bar(hp / Math.max(1, max));
  },
});

const unmount = hud.mount(vitals);
```

编译器把直接读取玩家属性的局部常量和 `const value = helper(player)` 提取到游戏脚本，把剩余表达式留给组件。使用只读的玩法函数，返回可序列化的数据。复杂的游戏条件可放进该函数，避免在界面重绘时执行扣血、写数据等操作。`preview` 可省略，字段名对应局部常量。没有提供预览值时使用 `??` 后的字面量或 0。预览不会连接游戏。

`component` 给每次调用独立的记忆空间。按固定顺序调用 `remember`、`onChange` 和动画函数。可重排的兄弟组件用 `key(id, () => ...)` 绑定身份，移出组件树后记忆会释放。`onChange` 首次显示时不执行。

```ts
const flash = rememberAnimation(0);
onChange(health, (next, previous) => {
  if (next < previous) flash.snapTo(1).wait(2).thenTo(0, tween(6));
});
return Opacity(flash.value, Image("textures/ui/flash.png", 80, 9));
```

`animateTo` 从当前画面打断旧动画，`thenTo` 追加一段。时长用游戏刻表示，`tween(8, t => t * t)` 可自定义缓动。`Opacity` 作用于整棵子树，`Clip` 从指定边裁切图片或色块，保持纹理和布局尺寸不变。

在 `component` 和 `definePlayerHud` 的内联函数中，编译器会把两边均为简单控件的三元表达式和相邻的 `if (...) return Text(...); return Text(...);` 转换成互斥显示的固定布局。含副作用的调用不会被展开到两个分支中。复杂布局仍用 `When`、`Visible` 或 `List` 显式保留位置。

每个项目同时挂载一个玩家 HUD。通过 `Stack` 组合多个面板。默认每 2 刻读取游戏数据，`interval` 可调整频率。动画期间按游戏刻重绘，静止时仅在读数变化或平台要求保活时发送。当前支持 Fabric、NeoForge 和国际基岩的 runtime 模式。网易规则模式不执行这些 TS 回调。基岩的原生控件与数据绑定由打包器自动生成。

完整示例见 [冬诗动态 HUD](../examples/winter-hud/README.md)。

## 交互界面

`defineScreen` 定义界面的内容与交互。打开时机由玩法代码决定，同一界面可以从多个入口打开。用 `Row`、`Column`、`Stack` 布局，`Pressable` 在按住期间展示另一份内容，松开恢复。两种状态共享命中区域。可以独立给 HUD 或界面里的文字、图片、布局添加 `Animated`，动画时长以游戏刻为单位。

```ts
import { defineMod } from "@dec-development/rimeweave";
import { animate, defineScreen, Pressable, Text } from "@dec-development/rimeweave/ui";

export const map = defineScreen({
  id: "trail",
  title: "雪山路线",
  render: () => Pressable(Text("按住查看下一站"), {
    pressed: animate(Text("沿河向北，穿过石拱门"), { duration: 5, opacity: [0, 1] }),
  }),
});

export default defineMod(({ onItemUseOnBlock }) => {
  onItemUseOnBlock("minecraft:compass", player => {
    player.whenTagged("explorer", explorer => explorer.openScreen(map));
  });
});
```

规则模式下，`onItemUseOnBlock` 在对方块使用指定物品时触发。上例仅向有 `explorer` 标签的玩家展示地图。使用 `player.tag("explorer")` 授予标签，或去掉条件直接调用 `player.openScreen(map)`。也可以从 `firstSeen` 等其他规则调用。切换手持物品不会触发。

在 Fabric、NeoForge 和国际基岩的 runtime 项目中，从 `@dec-development/rimeweave/runtime` 导入 `hud`，在任意游戏回调中调用 `hud.open(player, map)`。这不会替换已显示的 HUD。

`DragPath` 的 `dot` 接受点编号和选中状态，返回普通 UI 组件。构建时会为九个点分别计算两种状态。可以直接组合文字和底色，不需要准备方向贴图。

```ts
import { DragPath, Rect, Stack } from "@dec-development/rimeweave/ui";

const grid = DragPath({
  sequence: [1, 5, 9],
  dot: ({ id, selected }) => Stack([
    Rect(selected ? "#206955" : "#203042", 18, 18),
    Text(id, { width: 18, height: 18, align: "center" }),
  ]),
  line: { color: "#68EBD3", width: 3 },
});
```

[九宫格示例](../examples/hud-gestures/README.md) 在提示按钮上方放置 `DragPath`。一个界面可以有多个按钮、一个九宫格。全部九点均可起笔，答案仅用于提交判定。Fabric、NeoForge 和网易在松开时提交，国际基岩用原生表单释放指针，首点按下后经过的点都会被记录，需要点提交。客户端的解谜反馈不能作为服务端授权依据。

自定义指针界面可以用 `drawPattern` 累积路径，用 `PatternGrid` 画点和连线。命中半径和间距由渲染与输入共享。自定义轨迹可直接调用 `tracePoints(targets, from, to, radius)`，它会按划过的顺序返回线段触及的目标，并保留目标上的自定义字段。

## 平台机制

- Fabric 1.21.1 与 NeoForge 1.21.1 使用 LLVM AOT 服务端 SDK，通过对应加载器注册的客户端自定义网络包刷新 HUD，使用原生 GuiGraphics 绘制。仅变更状态时发送新画面。
- 国际基岩 1.21.50 使用 `Player.onScreenDisplay.setTitle`。通过 `root_panel.modifications` 注入项目专属控件，每个组件从 `#hud_title_text_string` 全局绑定持续提取数据，并通过 view binding 更新文字和可见性。`hud_title_text` 仅过滤本项目协议数据，保留原版普通标题。编译器为每个组件生成可见性和固定长度数据槽，进度条采用多级原生图片显示。SDK 每 20 tick 刷新已显示的 HUD。动态字符串支持 BMP Unicode，包括中文，每槽最多 48 UTF-8 字节，完整包最多 1024 字节。普通 title 会暂时占用此通道。
- 网易使用相同的 JSON UI 编译后端。rules 模式可调用 `player.showHud(definition, state)`、`player.hideHud()`，通过原生指令下发数据。数据型 HUD 的生成 Python ModSDK 系统也提供 `self.hud.show(playerId, hudId, state)`、`update`、`hide`，用于已有网易 Python 逻辑。普通 TS render 函数在规则构建时求值，网易完整 TS 游戏运行时仍待接入，因此网易 Python 端无法直接执行任意 TS render。

常驻 HUD 使用叠加层，需要自由指针的交互界面使用 `defineScreen`。基岩生成器会合并项目已有的 UI 文件索引及 HUD 修改项；同一控件存在冲突属性时报告明确的构建错误。跨平台字体来自各自游戏，与浏览器预览的字体存在差异。

## 统一布局与平台传输

`sdk/ui/index.mts` 定义组件和状态 API，`sdk/ui/layout.mts` 将组件树计算为逻辑像素布局和渲染指令，`sdk/ui/runtime.mts` 管理每个玩家的 HUD 状态、更新和生命周期。平台适配器消费同一布局，预览器也使用同一布局计算。

Java 后端直接传输已解析的渲染指令。基岩与网易共享 `sdk/ui/title-packet.mts` 的固定长度标题协议。每个包以 `rw:<项目 ID>:<HUD ID>|` 开头，每个图元依次占用一个可见性字节以及适用的数据槽：

| 字段 | 编码 |
| --- | --- |
| 可见性 | `Y` 或 `N` |
| 动态文本 | 52 字节，包含 3 字节长度头、1 字节 `r` 标记和最多 48 字节的 UTF-8 文本，其余用空格填充 |
| 进度 | `A` 到 `U` 对应 0 到 20 级 |

例如 `78 / 100` 的文本槽以 `_x9r78 / 100` 开头。长度头记录 `r` 标记和正文的总字节数。JSON UI 裁切后保留 `r`，再添加 `§` 组成格式重置码 `§r`，使数字开头的正文始终按完整字符串渲染，保留斜杠、单位和后续文字。

固定长度让原生 UI 编译器能够在构建时确定每个字段的读取位置。标题协议、字段长度和渲染器中的读取偏移使用共享定义。隐藏 HUD 时发送 `rw:<项目 ID>:hide`，平台组件根据包头切换可见性。

基岩 JSON UI 实现参考原版 `data/resource_packs/vanilla/ui/hud_screen.json`、冬之纪行诗的 HUD、JOJO BH 的标题全局绑定机制，以及 [JSON UI 字符串格式化与控件修改说明](https://wiki.bedrock.dev/json-ui/json-ui-intro)。

## 预览工具

使用 `Preview` 包装 UI 函数。它返回原函数并保留函数类型。编译器扫描项目 `src` 下声明的预览组件，使用对应 `defineHud` 的状态和布局。独立预览组件也可以直接返回组件，并通过默认参数提供预览状态，例如：

```ts
const EnergyBarPreview = Preview((state = { energy: 72, max: 100 }) => {
  return EnergyBar(state.energy, state.max);
});
```

`Preview` 是标准 TypeScript 函数，可以直接通过原生类型检查。Rimeweave 编译器和 VS Code 扩展会识别它，预览无需启动游戏。

```powershell
node lib/cli.mts hud-preview --project examples/hud
```

命令输出本地预览地址。在 VS Code 内可点击 `Preview` 声明上方的 **Preview HUD** CodeLens，或侧栏的 **HUD 预览**，打开内嵌编辑器预览。修改源文件自动重新编译，右侧状态表单实时驱动界面；编译错误时保留上次有效的 HUD。

完整源码位于 [examples/hud](../examples/hud/src/overlay.mts) 和 [examples/ui-data](../examples/ui-data/src/main.mts)。
