# 通用引擎工具

## 按模型命中实体

在实体的 `client` 里声明 `hitboxes: ["west", "east", "crown"]`。编译器读取这些骨骼的模型块、父级变换和主动作关键帧。`locator(name)` 读取这些骨骼及其父级上的挂点，未找到时返回 `undefined`。脚本可以直接查询[夜航鲸](../examples/lanternwake/src/whale.mts)摆动中的鳍。

```ts
const pose = whale.model;
const tip = pose?.locator("west_light"); // 当前帧的世界坐标
const hit = pose?.raycast({
  origin: player.eyePosition,
  direction: player.viewDirection,
  distance: 32,
}, player.dimension);
if (hit?.bone === "west") player.sendMessage("点亮了西侧的鳍");
```

每次读取 `entity.model` 取得一次姿态快照。`position` 是骨骼枢轴，模型块的 `center` 和八个 `corners` 都使用世界坐标。传入维度会检查方块遮挡。射线返回最近的骨骼名、块索引、距离和命中坐标。注册时的 `size` 仍控制物理碰撞。未绑定或已卸载的实体返回 `undefined`。

主动作支持数值关键帧、循环、保持、固定权重、缩放和父子旋转。动作时间轴同步回调按指定刻采样。常规查询使用 Java 服务端动作年龄，基岩版从加载或观察到状态变化时计时，重新加载时可能与客户端相位不同。客户端独立控制器、动态权重、并行动作、交叉混合和命中骨骼上的动态表达式暂不参与这套判定，开启模型命中时会在编译阶段明确报错。

## 局部空间查询

`defineHitboxes` 将多个局部空间形状绑定到类型化的名称。调用 `raycast` 时传入物体的位置和旋转即可复用同一组形状。坐标和距离使用游戏方块单位，旋转使用 Minecraft 的角度约定。

```ts
import { defineHitboxes, spatial } from "@dec-development/rimeweave/spatial";

const robot = defineHitboxes({
  core: spatial.sphere([0, 1.5, 0], 0.3),
  shield: spatial.box([-0.8, 0.4, 0.5], [0.8, 1.8, 0.8]),
});

// ray.origin 可以直接取 player.eyePosition。
// ray.direction 可以直接取 player.viewDirection。
```

`robot.raycast(ray, transform, dimension)` 返回最近的命中，包括 `id`、世界坐标、局部坐标和距离。第三个参数可省略，传入维度时使用原生方块射线限制可见距离。形状用于精确的脚本查询。物理引擎仍使用已注册的原生碰撞箱。

`robot.overlapSphere(center, radius, transform)` 返回与世界坐标球体重叠的所有部位名称。把半径设置为零可以判断一个点所在的部位。

`entity.motion.capture()` 记录位置、维度、旋转及速度。用 `entity.motion.restore(snapshot)` 恢复运动状态。技能回溯可以在进入动作时捕获状态，结束时恢复。此快照仅涉及运动属性。

## 粒子管理

`particles.spawn` 和 `world.spawnParticle` 共用运行时的粒子管理器。默认直接发射。需要限制负载时，在项目入口设置一次上限。

```ts
import { particles } from "@dec-development/rimeweave/runtime";

particles.setLimits({ maxParticles: 300, maxEmittersPerTick: 8 });
particles.spawn("winter:snow", { dimension: "overworld", x: 0, y: 80, z: 0 });
```

SDK 按定义中的数量、持续时间和生命周期估算同时存活的粒子数。动态表达式可以在定义上写 `estimate: { particles: 80, lifetimeTicks: 40, priority: 1 }`。仅有 ID 或无法推导的效果默认按 100 颗、100 刻处理，允许通过 `unknownEffectEstimate` 调整。超过每刻发射上限会排队，容量不足时优先保留高优先级的待发任务。`particles.stats` 提供已占用的估算数量、待发和活跃发射器数、丢弃次数。客户端动画自行播放的特效不计入脚本发射量。

## 多方块结构

`defineMultiblock` 提供 `find`、`matches`、`inspect` 和 `place`。其中 `inspect` 区分完整、缺少组成方块及未加载区域。`place(dimension, origin, rotation)` 检查目标区域并装配结构，有占用或未加载的格子时返回对应原因。该操作只接受空气作为放置目标，失败时恢复已经写入的格子。

## 大容量数据与生命周期

世界、实体和方块实体的数据存储分别通过 `world.data`、实体实例的 `self.data` 和 `dimension.getBlockEntity(position)?.data` 访问，支持 `get<T>(key)`、`set(key, value)`、`delete(key)`。在[方块和物品脚本](blocks-items.md)中，`self.data` 按定义中的字段名读写，例如 `self.data.casts++`。SDK 自动分片保存较大的 JSON 值，容量约为 100 万 UTF-16 码元，提交时校验分片完整性。已有的小数据保持原来的编码，调用方式一致。

实体的 `on.load(self, resources)` 会收到本次加载的资源管理对象。用 `resources.interval(callback, ticks)` 注册周期任务，用 `resources.own(unsubscribe)` 登记事件退订或其他清理函数。两种方法均返回可提前停止的函数。实体卸载、初始化失败或脚本释放时，SDK 按逆序自动清理。

## 时间轴

`defineTimeline(duration, cues)` 声明带类型的时间轴。每个 cue 包含游戏刻 `tick` 和任意类型化的 `value`，同一时刻可以安排多个事件。用 `timeline.player()` 建立独立播放实例，通过 `play()`、`pause()`、`seek(tick)` 和 `stop()` 控制播放。每个游戏刻调用 `advance(1)`，处理返回的事件即可。它可以驱动音乐、舞台效果、世界事件以及连续技能。

声音事件可调用 `dimension.playSound(sound, position, { volume, pitch })`，实体或方块也可直接调用 `self.playSound(sound, { volume, pitch })`。音高为播放倍率，十二平均律的半音偏移可用 `2 ** (semitones / 12)` 计算。

参见[机械控制方块](../examples/block-machinery/src/control-block.mts)和[粒子调度](../examples/particles/src/main.mts)。

## 渲染深度

实体的附加渲染层可组合 `surface.glow()`、`surface.color(r, g, b, a)` 和 `surface.depthTest("always")`。最后一项设置该层透过遮挡物显示，并关闭深度写入。默认使用 `"lessEqual"` 深度测试。Java 由原生渲染状态实现，基岩由材质状态实现。

运动回溯的完整用法见[回溯法杖](../examples/blocks-items/src/combat.mts)，透视渲染层见[寒霜守卫](../examples/entity-visuals/src/frost.mts)。
