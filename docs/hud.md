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

@Preview
export function EnergyPreview(state: { energy: number; max: number }) {
  return EnergyBar(state.energy, state.max);
}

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

## 平台机制

- Fabric 1.21.1 与 NeoForge 1.21.1 使用 V8 服务端 SDK，通过对应加载器注册的客户端自定义网络包刷新 HUD，使用原生 GuiGraphics 绘制。仅变更状态时发送新画面。
- 国际基岩 1.21.50 使用 `Player.onScreenDisplay.setTitle`。通过 `root_panel.modifications` 注入项目专属控件，每个组件从 `#hud_title_text_string` 全局绑定持续提取数据，并通过 view binding 更新文字和可见性。`hud_title_text` 仅过滤本项目协议数据，保留原版普通标题。编译器为每个组件生成可见性和固定长度数据槽，进度条采用多级原生图片显示。SDK 每 20 tick 刷新已显示的 HUD。动态字符串支持 BMP Unicode，包括中文，每槽最多 48 UTF-8 字节，完整包最多 1024 字节。普通 title 会暂时占用此通道。
- 网易使用相同的 JSON UI 编译后端。rules 模式可调用 `player.showHud(definition, state)`、`player.hideHud()`，通过原生指令下发数据。数据型 HUD 的生成 Python ModSDK 系统也提供 `self.hud.show(playerId, hudId, state)`、`update`、`hide`，用于已有网易 Python 逻辑。普通 TS render 函数在规则构建时求值，网易完整 TS 游戏运行时仍待接入，因此网易 Python 端无法直接执行任意 TS render。

HUD 当前为只读叠加界面。自定义按钮和互动窗口需另行接入各平台的屏幕或表单 API。基岩生成器会合并项目已有的 UI 文件索引及 HUD 修改项；同一控件存在冲突属性时报告明确的构建错误。跨平台字体来自各自游戏，与浏览器预览的字体存在差异。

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

在 UI 函数上直接添加 `@Preview`。编译器扫描项目 `src` 下标记的函数，使用对应 `defineHud` 的状态和布局。独立预览函数也可以直接返回组件，并通过默认参数提供预览状态，例如：

```ts
@Preview
function EnergyBarPreview(state = { energy: 72, max: 100 }) {
  return EnergyBar(state.energy, state.max);
}
```

Rimeweave 编译器和 VS Code 扩展支持函数上的 `@Preview` 注解。使用 `rimeweave check` 进行项目类型检查，其他 TypeScript 语法和类型诊断仍正常生效。预览无需启动游戏。

```powershell
node lib/cli.mts hud-preview --project examples/hud
```

命令输出本地预览地址。在 VS Code 内可点击 `@Preview` 上方的 **Preview HUD** CodeLens，或侧栏的 **HUD 预览**，打开内嵌编辑器预览。修改源文件自动重新编译，右侧状态表单实时驱动界面；编译错误时保留上次有效的 HUD。

完整源码位于 [examples/hud](../examples/hud/src/overlay.mts) 和 [examples/hud-rules](../examples/hud-rules/src/main.mts)。
