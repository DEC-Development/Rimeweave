# 离线 Wiki 与模拟器 SDK

在仓库根目录安装依赖后，生成一个可独立分发的网页。

```sh
node lib/cli.mts build wiki -p examples/lanternwake
node lib/cli.mts build bedrock --wiki -p examples/creative
```

第一个命令只生成 `examples/lanternwake/dist/lanternwake-1.1.0-wiki.html`。第二个命令把网页和基岩版附加包一起放进项目的 `dist/`。项目内也可执行 `npx rimeweave build wiki`，开发时用 `npx rimeweave watch wiki` 在保存后重新构建，再刷新网页。VS Code 的构建目标列表支持 `wiki`。

Wiki 是构建产物，沿用项目的游戏目标。不要把 `wiki` 写进 `rimeweave.json` 的 `targets`。从编译器 API 调用时可以传入 `build(root, "wiki")` 或 `build(root, "bedrock", true, { wiki: true })`。在自定义编译后端中，`createWikiCatalog(config, declarations, rules)` 取得目录数据，`compileWiki(config, declarations, rules)` 返回完整 HTML。两者从 `@dec-development/rimeweave/compiler` 导入。

## 打开与试用

![夜航鲸的离线测试场景，显示玩家、状态切换和事件记录](images/wiki-simulator.png)

把 HTML 复制到其他电脑，直接在支持 WebGL 2 的浏览器中打开。脚本、模型、纹理、样式和数据都在这一个文件里。首次编译 Markdown 项目依然可能需要 Agent，生成的网页无需网络服务。

- 点击底部缩略图或按左右方向键翻页。按 `/` 打开目录，搜索名称、资源 ID 或设计意图，按 Enter 打开首个匹配项。目录还可以按创造栏和分组筛选。
- 拖动旋转，滚轮缩放。切换动画、变速、暂停、拖动时间轴或逐刻推进。右侧查看属性、行为、作者备注和原始声明。
- 进入模拟器后，按 **L** 锁定鼠标，按 **Esc** 释放。浏览器不允许锁定时，按住画面拖动也能转向。按 **V** 切换第一、第三人称。第三人称下滚轮调整距离，靠墙时镜头自动收近。
- **WASD** 移动，空格跳跃。双击 W 或按住 R 前进可疾跑，按住 Shift 潜行并在边缘止步。行走时能自动跨过不高于 0.6 格的台阶。
- 第一人称或锁定鼠标时用准星瞄准，滚轮切换快捷栏。第三人称解锁时可以直接点击场景。左键挖掘或攻击，右键放置、使用或交互，锁定后可按住连续操作。中键选取快捷栏已有的方块，数字键切换槽位。快捷栏用于测试，不消耗模拟背包。
- 选中物品或方块条目后，它会出现在首个槽位。F 攻击，E 交互，右侧动作按钮可直接进入实体状态。
- 在“测试”面板保存快照，改变世界后点击恢复。快照属于当前实例，切换条目、重开场景或刷新会丢失。事件记录会保留恢复操作，方便比较。

## 让读者明白设计意图

在内容声明中添加可选的 `wiki` 字段。实体、方块、物品、粒子定义、配方、界面和状态等声明可以复用 `WikiNotes`。这些文字和资源会公开在网页里。只填写可以随作品发布的内容。

```ts
import type { WikiNotes } from "@dec-development/rimeweave";
import { defineItem } from "@dec-development/rimeweave/item";

const guide = {
  intent: "引导玩家观察鲸鳍上的光。",
  notes: "在鲸身 32 格以内使用。",
  steps: ["召唤夜航鲸。", "依次点亮两侧的鳍。"],
} satisfies WikiNotes;

export const compass = defineItem({
  id: "compass",
  displayName: "星潮罗盘",
  texture: "textures/item/compass",
  wiki: guide,
});
```

`wiki.title` 覆盖目录名称。`wiki.animation` 选择默认演示片段，例如 [夜航鲸的 drift](../examples/lanternwake/src/whale.mts)。模型读取项目的 Bedrock 几何、骨骼层级、逐面或盒式 UV、缩放和旋转。动画使用共享关键帧采样器，纯时间表达式按 20 Hz 烘焙。需要游戏实时变量的轨道会标为“部分轨道”。没有模型的实体只展示碰撞尺寸。

## 独立安装模拟器

在框架根目录运行 `npm run simulator`，将生成的 `dist/dec-development-rimeweave-simulator-0.1.0.tgz` 复制给其他项目。运行 `npm install ./dec-development-rimeweave-simulator-0.1.0.tgz` 后从 `@dec-development/rimeweave-simulator` 导入。包里提供 ES 模块和类型声明，核心无需安装框架 CLI。使用 `@dec-development/rimeweave-simulator/three` 时另装 `three@^0.180.0` 以及对应 TypeScript 类型。详见[独立包说明](../simulator/README.md)。

## 不开网页，直接运行模拟

在链接框架源码的工作区，`@dec-development/rimeweave/simulator` 是纯 TypeScript 入口，无需浏览器、WebGL、游戏客户端和文件系统。调用方拥有时钟，`step(1)` 推进一个游戏刻，20 刻等于一秒。可以在调试器、测试进程和浏览器里使用相同接口。

```ts
import { Simulation, VoxelWorld } from "@dec-development/rimeweave/simulator";

const world = new VoxelWorld();
for (let x = -4; x <= 4; x++)
  for (let z = -4; z <= 4; z++)
    world.setBlock(x, -1, z, "minecraft:stone");

const sim = new Simulation({
  world,
  definitions: [{ id: "guard", health: 10, power: 2, goals: ["meleeAttack"] }],
});
const stop = sim.subscribe(event => console.log(event.tick, event.type, event.message));
const guard = sim.spawn("guard", { x: 0, y: 0, z: 3 });
const before = sim.snapshot();
sim.interact(guard, "hurt", 4);
sim.step(10, { x: 1 });
sim.restore(before);
if (sim.actors[0].health !== 10) throw Error("生命值没有正确恢复");
stop();
```

`snapshot()` 返回可 JSON 序列化的玩家、实体、方块、时间和下一实体编号。恢复时使用相同的规则和实体定义，重新从 `sim.actors` 查找对象。`reset()` 返回构造时的初始世界。`VoxelWorld` 提供稀疏方块读写、快照、AABB 碰撞和射线查询。`Simulation` 通过 `solid(id)` 接受布尔值或以 16 像素为单位的碰撞盒。

### 在自己的工具里渲染

从 `@dec-development/rimeweave/simulator/three` 按需导入 Three.js 适配层。相机、输入、帧循环与贴图生命周期由宿主管理。模型坐标使用 16 像素一格，世界坐标 Y 轴向上。

| API | 用途 |
| --- | --- |
| `createModel(geometry, texture, layers)` | 返回 `root`、`bones`、`pose(clips, seconds)` 与 `dispose()`。传入单个几何对象和 Three.js 纹理。 |
| `createPlayerModel()` | 返回方块人模型、步行动画与释放方法。 |
| `createTerrain(world, resolveBlock)` | 每个 16 × 16 区域按材质批处理。解析器返回 `{ material, geometry? }`。修改方块后调用 `rebuild({x,z})`，卸载时调用 `dispose()`。 |

### 加载地图

将地图保存在项目 `assets/wiki/world.json`。`spawn` 是玩家脚底的世界坐标，`camera` 为可选的相机绝对坐标。方块坐标必须是整数，空气可省略。自定义 ID 使用项目命名空间。未提供地图时使用内置试验岛。

```json
{
  "version": 1,
  "spawn": { "x": 0.5, "y": 1, "z": 0.5 },
  "camera": { "x": 4, "y": 4, "z": 6 },
  "blocks": [{ "x": 0, "y": 0, "z": 0, "id": "minecraft:stone" }]
}
```

在独立工具中使用 `readWorldMap(json)` 校验地图，`new VoxelWorld(map.blocks)` 创建世界。项目模型沿用自己的几何与逐面贴图。默认岛屿使用随框架分发的[像素材质](../lib/wiki/tiles/README.md)。在项目的 `assets/textures/blocks/` 中放入同名 PNG 即可覆盖，例如 `grass_block_top.png`、`grass_block_side.png` 和 `dirt.png` 分别决定草方块的顶面、侧面和底面。原木的端面使用 `oak_log_top.png`，侧面使用 `oak_log.png`。这些材质会嵌入单文件网页。

## 模拟范围

模拟器支持玩家移动、跳跃与碰撞、方块增删、基础追踪和攻击、声明式事件跳转和定时状态变化。规则模式支持首次进入、间隔与物品对方块触发，以及消息、物品、标签、条件。其他操作记录为未模拟。网页不会执行项目里的任意 TypeScript 回调或原生命令。实时 IK、视觉变量、完整寻路、红石、网络与平台特有事件仍需在游戏里验证。手动切换状态展示动作效果，无法验证脚本里的前置条件。

运行 `node --test test/simulator*.test.mts test/wiki.test.mts` 可独立验证地图、模拟器、模型采样和网页构建。
