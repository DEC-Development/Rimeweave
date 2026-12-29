# 世界渲染

`@dec-development/rimeweave/render` 将场景投影到可读取的颜色和深度缓冲。相机和网格只依赖 TypeScript。读取维度、调度和显示使用 SDK 运行时。项目选择 `"mode": "runtime"`。

## Fabric 世界视图

`render.supportsWorldView` 标识 Fabric 运行时。`render.setWorldView(player, id, view, screen)` 把世界的一个视角显示到独立的空间矩形 `screen` 上。`screen.normal` 指向观看者，`view.window.normal` 指向取景方向。`view.near` 默认裁到取景窗口，`far` 默认 256。每个 ID 绑定一次，替换时复用 ID，停止时调用 `render.clearWorldView(player, id)`。同一客户端最多八个视图，每个可见视图都要额外渲染一次世界，避免在每刻重新绑定。

机位可以使用固定的 `position`、相对客户端眼睛的 `offset` 或从函数采样的 `grid`。下面的取景窗口朝正 Z。观察者沿 Z 前进一格，虚拟机位前进两格，横向偏移随深度弯曲。

```ts
import { render } from "@dec-development/rimeweave/render";
import { vec, type Vector3, type Player } from "@dec-development/rimeweave/runtime";

function show(player: Player) {
  if (!render.supportsWorldView) return;
  const screen = { center: vec.of(0, 66, 0), normal: vec.of(0, 0, -1), width: 3, height: 3 };
  const window = { ...screen, center: vec.of(12, 66, 0), normal: vec.of(0, 0, 1) };
  const map = (p: Vector3) => vec.of(12 + p.x + 0.03 * p.z * p.z, p.y, 2 * p.z);
  const grid = render.sampleSpace(map, vec.of(-8, 58, -16), vec.of(16, 16, 16), 6);
  render.setWorldView(player, "bend", { grid, window }, screen);
  return () => render.clearWorldView(player, "bend");
}
```

`sampleSpace(map, min, size, count)` 每轴采 2 至 8 个点。客户端逐帧对眼睛位置做三线性插值，超出采样范围不显示。仿射变换每轴两个点即可。`render.intersectSurface(screen, start, end)` 返回正面穿过矩形的交点、线段比例 `t` 和局部坐标。脚本可用 `map(end)` 保留越界位移，用 `render.mapVector(map, end, velocity)` 计算局部速度，视线方向变换后应归一化。反向移动需另给逆映射。Fabric 世界视图项目在同维度传送玩家时，可给 `player.teleport` 的第二个参数传入 `{ relativeYaw }`，按角度同步旋转客户端当前视线和水平速度，传 0 保持原方向，俯仰角和竖直速度不变。`render.drawRects` 在平面局部坐标画色块，省略 ttl 时保留至显式清除、换维度或断线，`render.clearSurface` 可提前清除。

`render.surfaceAxes(surface)` 从 `normal` 和可选的 `up` 得到正交基。`render.surfaceTransform(from, to, depthScale)` 的 `point` 按两个矩形宽高比和深度比例映射位置，`direction` 只旋转方向。设置投影窗口的宽高为源矩形宽高乘以 `k`，深度比例也取 `k`，三个轴就使用相同的线性尺度。折界器让竖直门的底边对齐，并把同一比例用于眼睛、出口点和玩家的空间尺度。`player.setScaleFactor(k)` 通过此模组独立的原生属性修饰符改变玩家大小、步距、交互距离、跳跃和重力大小。重力方向保持竖直向下。`player.findFreePosition` 最后一个参数是相对当前体型的倍率，可在传送前测试空间。原生属性修饰符是临时的，示例另存 `fold.factor`，重进时恢复。

`view.warp` 可选用 `render.sampleWarp((u,v) => [u,v], fadeDistance)` 生成的 32 × 32 网格。参数和返回值均为左下角起算的 0 至 1 纹理坐标。网格只改变像素采样，不改碰撞。默认不开启。`follow` 预览穿面时的视角，跨朝向时通过 `relativeYaw` 和 `relativePitch` 传递转角，客户端旋转速度并逐渐消除相机侧倾。

当前只使用本维度已加载场景，门内只合成出口前方可见的视图及对应同名边框，排除出口自身。每帧最多额外更新一个嵌套视图，缓存上限为 512 × 512。更深的重复图像来自上一轮缓存，快速移动时会有延迟。参见[折界器](../examples/render/src/fold-key.mts)。

## 场景

用 `render.scene()` 创建场景，加入模型，再对一个或多个玩家调用 `show`。下面的函数接收一个 SDK 玩家，返回场景供调用方隐藏或释放。

```ts
import { render } from "@dec-development/rimeweave/render";
import { vec, type Player } from "@dec-development/rimeweave/runtime";

function showcase(player: Player) {
  const scene = render.scene({ interval: 2 });
  const cube = scene.box({
    material: "minecraft:grass_block",
    rotation: vec.of(-20, 35, 0),
  });
  scene.onFrame(({ delta, seconds }) => {
    cube.rotation.y += 45 * delta;
    cube.position = vec.of(0, Math.sin(seconds * 2) * 0.12, 0);
  });
  scene.show(player);
  return scene;
}
```

默认显示面在玩家眼睛前方 3 格，大小 3 × 2 格，朝向在首次显示时固定。默认相机让观察者从局部坐标的 −Z 侧看向原点，近裁面位于 z = −1.5。模型的位置、尺寸以格计，旋转按 Y、X、Z 顺序应用，单位为度。材质可填 RGB 或带命名空间的方块 ID。

- `scene.add(mesh)` 可以接入底层的 `render.model`、`render.plane`、`render.box` 和自定义网格。返回的实例共享顶点和索引，每个实例独立设置 `position`、`rotation`、`visible`。调用 `scene.remove(instance)` 移除。
- `scene.show(player, display)` 可以给不同玩家指定不同的显示位置。同一玩家再次调用会更新显示面。玩家退出或换维度时自动停止向该玩家发送。
- `scene.hide(player)` 移除一个观察者。最后一个观察者离开时停止计时并释放离屏缓冲，下次显示时从原动画时间继续。`scene.dispose()` 永久释放该场景。已发出的画面会在客户端到期后消失，基岩版的静止面片可能多停留几刻。
- `scene.onFrame` 传入 `tick`、`seconds`、`delta`，后两者以秒计。每个场景每次更新调用一次。返回值是取消订阅函数。

## 给场景换相机

例如在固定显示面上观看远处的地形和生物。相机和采集范围都用世界坐标，可以独立修改相机的位置和朝向。

```ts
const camera = render.createCamera({
  position: vec.of(100, 68, 96),
  forward: vec.of(0, -0.2, 1),
});
const monitor = render.scene({
  camera,
  clear: 0x93d3ff,
  display: {
    position: vec.of(0, 65, 3),
    direction: vec.of(0, 0, -1),
    size: [3, 2],
  },
});
const detach = monitor.capture(player.dimension, {
  origin: vec.of(94, 60, 100),
  size: vec.of(12, 12, 12),
  blocksPerFrame: 384,
  entities: true,
});
monitor.show(player);
```

一个场景可以添加多个采集区，调用 `detach()` 停止采集对应区域。`entities` 默认为 true，可关闭或提供 `(entity, position) => Mesh | readonly Mesh[] | undefined`。每帧只采集一次，固定相机也只渲染一次。需要每位观察者独立取景时，给 `camera` 传 `(viewer, display) => Camera | undefined`，返回 undefined 会跳过这个观察者。

## 视差窗口

`render.portal` 把世界采集和视差相机组合成普通的 `Scene`，可以继续加入网格和动画。在入口的 `direction` 填朝向观察者的法线，在出口填要看的方向。

```ts
const windowScene = render.portal({
  entrance: {
    position: vec.of(0, 65, 3),
    direction: vec.of(0, 0, -1),
    size: [3, 2],
  },
  exit: {
    dimension: world.getDimension("nether"),
    position: vec.of(100, 65, 100),
    direction: vec.of(1, 0, 0),
  },
});
windowScene.show(player);
```

默认采集区为出口前方 4 格附近的 11 × 9 × 11 格，可以用 `region` 覆盖原点、尺寸和采集选项。只读已加载的区块。场景默认每 4 刻更新，采样分辨率 144 × 96，每帧最多 192 个面片，可分别通过 `interval`、`resolution`、`maxTiles` 调整。

### 穿越检测

`windowScene.crossing(previous, current)` 检测一段移动是否从正面穿过指定入口。只在门内相交时返回结果。`position` 是到达出口后的坐标，保留越过平面的那一段距离。`horizontal`、`vertical` 是交点相对门中心的偏移，单位为格。`transform(vector)` 可以把速度或视线旋转到出口方向。检测本身不移动实体。

[双向门](../examples/render/src/gates.mts) 用胸口位置做逐刻检测，在入口给玩家身体留出余量，再检查出口的落脚点和净空。只允许持有碎片的玩家穿越，其他生物仍在原地活动。玩家模型根据移动距离、视线俯仰、冲刺、下蹲、游泳和离地状态推算姿态，动物腿部绕关节摆动。模型会跟随真实位置更新，未接入客户端的完整动作轨道、皮肤和装备。

## 底层接口

### 先画一帧

```ts
import { render } from "@dec-development/rimeweave/render";

const target = render.createTarget(96, 64);
const camera = render.createCamera({
  position: { x: 0, y: 1, z: -3 },
  forward: { x: 0, y: 0, z: 1 },
  fov: 65,
});
const cube = render.box({ x: 0, y: 1, z: 0 }, { x: 1, y: 1, z: 1 }, 0x48e3ea);
cube.yaw = 30;
camera.render({ target, scene: [cube], clear: 0x93d3ff });
const center = target.pixel(48, 32);
```

相机使用世界坐标，默认向上为 +Y。向上与前向不能平行。视场角以度计。透视投影裁剪近远平面，并按像素比较相机前向深度。屏幕左上角为原点，颜色为 `0xRRGGBB`，`transparent` 表示镂空，空像素的深度为正无穷。可直接访问 `target.pixels` 和 `target.depth`。每条边最多 4096，面积最多 4194304 像素。

`Mesh` 接受顶点、三角形索引、整体颜色、逐三角形颜色和可选纹理。顶点 `u/v` 从 0 到 1，纹理采用透视校正和最近邻采样。网格先按 Y、X、Z 旋转再平移，原有的 `yaw` 叠加到 Y 轴旋转。`render.plane(surface, target)` 可以把上一帧作为另一台相机场景里的贴图。读写必须使用不同目标，递归效果需要交替使用两个目标。`clear: false` 保留前一遍的颜色和深度。

## 从世界采集

```ts
import { world } from "@dec-development/rimeweave/runtime";

const region = render.capture(world.getDimension("overworld"), {
  origin: { x: -5, y: 60, z: 0 },
  size: { x: 10, y: 8, z: 10 },
});
region.refresh(800);
camera.position = { x: 0, y: 65, z: -3 };
camera.render({ target, scene: [region.terrain, ...region.entities()] });
```

采集区从整数原点开始，各轴上界不包含在内，体积上限为 32768。每次 `refresh(n)` 最多读 4096 格，默认 256 格。一次完整扫描后返回 true，替换变化的网格，保留旧画面直到扫描完成。空气、未加载区域和内部面被跳过。方块以立方体表示。默认保留方块 ID、朝向面和经过透视校正的 UV，显示时由客户端采样纹理。传 `color(typeId, position)` 会切换到自定义纯色模式，返回 undefined 隐藏方块。

`region.entities()` 独立查询附近实体，默认检查最多 32 个候选。已绑定的 SDK 模型复用碰撞检测采样后的世界空间顶点，猪、牛、羊、鸡使用分部件模型和本机基础贴图，根据实体位置、朝向和位移更新。玩家、村民、僵尸、骷髅使用简化人形，其他未适配的实体使用占位体。尚未同步个体皮肤、幼体比例、装备和生物变种。可传 `region.entities((entity, position) => ...)` 返回自定义网格、网格数组或 undefined。`render.model(pose, (bone, index) => ...)` 可逐块上色或隐藏。跨项目的模型数据不会自动共享。

## 将画面放进世界

```ts
import { system } from "@dec-development/rimeweave/runtime";

const screen = {
  id: "monitor",
  center: { x: 0, y: 65, z: 3 },
  normal: { x: 0, y: 0, z: -1 },
  width: 3, height: 2, ticks: 4,
};
const stop = render.onFrame(system, screen.ticks, () => {
  region.refresh();
  camera.render({ target, scene: [region.terrain, ...region.entities()], clear: 0x93d3ff });
  for (const player of world.getPlayers()) {
    if (player.dimension.id === "overworld") render.present(player, target, screen);
  }
});
```

显示面竖直，法线水平且指向正面，宽高以格计。相同画面可共享一次相机计算。要做视差窗口，为每个观察者单独调用 `render.portalCamera(player.eyePosition, screen, exit)`。出口的法线指向要看的方向。相机按观察者相对入口的偏移做非对称投影，裁掉出口背面的物体。人在入口背面时返回 undefined。见[视差窗口示例](../examples/render/src/looking-glass.mts)。

`onFrame` 以游戏刻调度，回调中的秒数按每秒 20 刻换算。停止时调用 `stop()`，不再使用目标时调用 `target.dispose()`。`ticks` 取值 1 到 40，表示显示面的预期更新间隔。每帧最多发送 `maxTiles` 个面片，默认 128。检查 `present` 的返回值可以得到采样宽高、面片数量和本帧是否保留三维几何（`spatial`）。

### 视差窗口的几何

`portalCamera` 渲染方块和盒状模型时，离屏缓冲负责判定哪些面可见。显示层保留每个面的三维中心、两条边的方向和长度，以眼睛为中心等比缩放场景，使它落在眼睛和窗口之间。相邻面仍共用角点。第一人称下，完整方块的轮廓精度由客户端决定。采样分辨率过低时可能漏掉很窄的可见面。

窗口边缘会截断部分方块。显示层在方块自身的平面内切分这些面，在窗口边界用同材质窄条补齐缺口。斜切处的纹理仍有近似。观察者移动时需要重新计算这一帧，第三人称相机或两帧之间的移动可能产生偏差。

可见面超限时先从远处开始合并同材质、共面、共整条边的方块面。合并后共用一张纹理，远景的纹理比例可能改变。实体和角色皮肤保留独立的变换。普通相机、二次合成、自由三角网格或合并后仍超过面片上限的场景使用平面输出，`spatial` 为 `false`。此时合并同色或同面相邻像素，必要时降低分辨率。

## 原版纹理

方块的顶面、底面和四个侧面分别记录。三维模式下由客户端绘制面之间的遮挡。平面模式合并矩形时保留每个方块的边界。纹理在客户端才解析，所以服务端读取 `target.pixel()` 得到的是近似色。合并前会记录每个面的透视变换，按显示矩形的边界反求 UV。单行和单列也会计算实际覆盖面积。使用 `render.plane()` 合成到另一张目标时会串联两次变换。

基岩编译器可读取安装目录下的 `data/resource_packs/vanilla` 及不高于目标版本的补丁。Windows 会查找项目所在盘和系统 Program Files 中按版本命名的 Minecraft 目录，也支持通过 `Get-AppxPackage` 定位 Microsoft Store 安装。设置 `RIMEWEAVE_BEDROCK_PACK` 可优先使用指定目录，例如专用服务器的 `resource_packs/vanilla`。

```powershell
$env:RIMEWEAVE_BEDROCK_PACK = "D:\Program Files\Minecraft26_32\data\resource_packs\vanilla"
node lib/cli.mts build bedrock -p examples/render --minecraft 1.26.32
```

编译器合并 `blocks.json`、`textures/terrain_texture.json` 与 `textures/flipbook_textures.json`，读取动画贴图尺寸，生成纹理路径、各面绑定和动画参数。包内只携带索引、显示用粒子定义和白色像素。原版贴图取自客户端，修改相同路径的资源包会影响外观。没有本地资源目录时使用常见方块的内置路径表，无法解析的面保留近似色。

方块贴图索引和玩家缩放支持读取散装文件及 `__brarchive` 目录中的 v1 归档。启用缩放时，优先使用项目行为包的 `entities/player.json`，否则从安装目录的 `behavior_packs` 按版本从新到旧查找该定义。构建时只读取安装目录。

Java 从客户端默认方块状态的模型中取对应面第一张贴图，无该面时取模型粒子贴图。基岩按方块标识匹配面，草方块使用原版预着色资源，水面使用近似着色。平面模式下的矩形只支持轴对齐的 UV 裁切。有剩余绘制空间时优先细分透视变形较大的区域。近乎平行于视线的面仍可能出现变形和阶梯边缘。复杂几何、朝向状态、群系颜色和多层透明材质无法保证与原版完全相同。

## 平台差异

- Fabric 和 NeoForge 1.21.1 通过已有客户端通道接收画面，在世界渲染事件中用四个顶点绘制每个面。客户端以显示面 ID 更新帧，单个客户端最多同时保留 64 个显示面。
- 基岩版需选择框架的 1.21.120 或更新目标。构建器生成显示用的粒子资源，按玩家发出短寿命粒子，分别设置每个面的法线、旋转、尺寸和 UV。当更新间隔至少为两刻且面片达到 32 个时，客户端显示所需的粒子分两批发送。高频更新下，位置、材质、大小、方向和 UV 完全相同的面片交替续期，已变化的面片直接进入当前批次。粒子寿命留出短暂重叠，快速移动时可能看见旧画面的残影。覆盖范围、延迟和可见数量受客户端粒子系统影响，无法保证相邻两帧无缝交替。不要将高分辨率目标逐像素发送给多人。
- 这套软件渲染器只绘制传入的网格。原版实体模型、天空、动态光影、客户端 GPU 帧缓冲和自动跨维度加载均未接入。网易运行时和 LeviLamina Node 模式没有对应显示接口。
