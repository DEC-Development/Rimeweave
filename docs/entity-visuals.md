# 实体动作与动画

使用 [TypeScript 骨骼动作、玩家动画与材质](motion.md) 编排时间轨道、动态骨骼和渲染效果。

[哨兵与霜卫 Boss](../examples/entity-visuals/src/guards.mts) 使用同一个 [施法动作和模型](../examples/entity-visuals/src/frost.mts)。动作负责指定持续时间、AI、移动速度、动画与时间轴。实体只需决定什么时候使用它。

```ts
import { ai, entity } from "@dec-development/rimeweave/entity";
import { frostCast, model } from "./frost.mts";

export const sentinel = entity("sentinel", {
  health: 40,
  size: { width: 0.8, height: 1.8 },
  movement: 0.22,
  behaviors: [ai.wander(4), ai.lookAtPlayer(5)],
  client: model,
  actions: { idle: { blendTicks: 3 }, casting: frostCast },
  on: { hurt: "casting", interact: "casting" },
});
```

`idle` 是默认动作，可以省略。实体处于 `idle` 时，`client.locomotion` 根据移动情况切换待机和行走。主动作接管这段时间的移动动画，结束后恢复移动表现。辅助通道可以叠加动画。动作里的 `layers` 只在它生效时渲染，`attachments` 随动作开始和结束。模型与动画可以从 Blockbench 导出到 `assets/models` 和 `assets/animations`。

## 连招和打断

下例节选了 Boss 的动作与决策。蓄力期间挨打会进入硬直。第一次受击后血量降到一半或以下时，转阶段优先于硬直。狂暴后的双发使用同一份施法定义，第一发接第二发，第二发接收招。

```ts
actions: {
  windup: { duration: 12, movement: 0, behaviors: [ai.lookAtPlayer(0)], play: "idle", next: "casting" },
  casting: { ...frostCast, next: "recover" },
  recover: { duration: 16, movement: 0, behaviors: [], play: "idle" },
  stagger: { duration: 8, movement: 0, behaviors: [], play: "idle" },
  enrage: { duration: 20, movement: 0, behaviors: [], play: "cast", next: "burst" },
  burst: { ...frostCast, next: "casting" },
},
on: {
  hurt(self, current) {
    if (!self.data.get<boolean>("enraged") && (self.health ?? 200) <= 100) {
      self.data.set("enraged", true);
      return "enrage";
    }
    if (current === "windup") return "stagger";
    if (current === "idle") return self.data.get<boolean>("enraged") ? "burst" : "windup";
  },
},
```

每个实体拥有主动作通道，也可以声明具有独立时间轴的辅助通道。阶段标记保存在各自的 `self.data` 中，所以施法、受击和收招可以跨阶段复用。动作名用小写字母开头，可含数字和下划线，最多 32 个字符。`entity` 从 `actions` 推导 `current`、`next` 和决策返回值。独立文件里的动作可以用 `satisfies EntityAction` 获得参数提示。

- `duration` 的单位为游戏 tick。到时进入 `next`，主通道省略 `next` 则回到 `idle`，辅助通道则结束。无时限动作一直持续到被切换。动作不能直接接自身。
- `on.hurt` 和 `on.interact` 可以直接指定动作，也可以用同步函数选择。可选的 `on.tick(self, current)` 每个脚本 tick 做一次决策。返回其他动作会打断当前动作，返回当前动作或 `undefined` 会保持进度。需要防止打断时，在回调中检查 `current`。脚本读到的是宿主已应用的动作，原生切换可能到下一 tick 才可见。
- 切换时旧动作的计时器和后续时间点停止，已发出的回调可能仍在宿主事件队列中。每个动作独立继承实体的默认 `movement` 和 `behaviors`。要禁用默认目标可传 `behaviors: []`。
- 固定动作、计时和直接触发可以用于规则模式。决策函数、时间轴回调和生命周期回调需要 runtime 模式。当前支持 Fabric、NeoForge 与国际基岩，网易尚无服务端动作支持。

## 并行动作

同一份 `actions` 可以配置独立通道，例如让一个实体一边挥剑，一边释放防护效果。

```ts
actions: {
  swing: {
    duration: 20,
    play: "attack",
    movement: 0,
  },
  barrier: {
    channel: "defense",
    duration: 40,
    play: "shield",
    timeline: [
      { tick: 5, run(self) { self.data.set("shield", true); } },
    ],
    onExit(self) { self.data.set("shield", false); },
  },
},
on: {
  interact(self) {
    self.actions.start("barrier");
    return "swing";
  },
  hurt(self) {
    if ((self.health ?? 0) < 10)
      self.actions.stop("defense");
  },
},
```

一个通道同一时刻有一个动作，不同通道独立进展。主通道名为 `main`，由原生 AI 和计时器驱动。移动速度与原生行为在主通道配置。辅助通道在服务端按 tick 执行脚本，并通过同步的实体属性驱动各自的客户端动画，支持 `play`、混合、材质层、粒子挂点及时间轴。

- `self.actions.start(name)` 尝试启动，返回是否成功。传入 `{ interrupt: true }` 可以替换同通道正在运行的另一个动作。重复启动同一动作保留进度。
- `self.actions.current(channel)` 查询指定通道，默认查询主通道。 `isRunning(name)` 检查指定动作。
- `stop(channel)` 结束指定通道，默认结束主动作。 `stopAll()` 同时结束所有通道。
- `next` 链接同一通道的动作。显式打断或自然结束会调用 `onExit`，并停止后续时间点。
- 辅助通道需要 runtime 模式，生命周期属于当前加载的实体。卸载后时钟和脚本任务释放，重新加载时从空闲开始。跨存档的玩法数据可以放进 `self.data`。

每个通道独立播放动画并累加骨骼变换。通常让挥剑、盾牌和表情控制不同骨骼。完整并行动画参见[霜卫示例](../examples/entity-visuals/src/guards.mts)。

动作还可以直接声明异步 `run(self)`。例如在技能中等待十个 tick 后计算周围目标。等待由动作的通道管理，动作结束或被打断时自动取消。`run` 的完成不会自动结束动作，结束时间仍由 `duration`、`next` 或显式调用 `stop` 决定。`on.load(self)` 每次实体加载后调用，`on.unload(self, reason)` 用于释放脚本资源，卸载时实体可能已经不可操作。

```ts
cast: {
  duration: 30,
  play: "cast",
  async run(self) {
    await self.waitTicks(10);
    for (const target of self.nearbyEntities(4, { exclude: [self] }))
      target.damage(6, { source: self, cause: "magic" });
  },
},
```

## 动作时间轴

主动作的玩法回调由服务端原生计时器驱动，辅助动作使用各自的服务端脚本时钟。客户端根据同步的动作播放动画和粒子。两者共用相对时间点，玩法逻辑也能在完全没有模型的实体上运行。时间点从 0 开始，必须小于动作持续时间。

```ts
import type { EntityAction } from "@dec-development/rimeweave/entity";
import { frostAura, frostPulse } from "./particles.mts";

const attack = {
  duration: 24,
  play: "attack",
  attachments: [
    { particle: frostAura.id, locator: "hand", space: "local" },
    { particle: frostAura.id, locator: "core", space: "world" },
  ],
  timeline: [{
    tick: 10,
    effect: { particle: frostPulse.id, locator: "hand" },
    run(self, cue) {
      self.data.set("last_attack_tick", cue.tick);
    },
  }],
} satisfies EntityAction;
```

## 视觉过渡与模型挂点

`client.locomotion` 可以写成 `{ idle: "idle", walk: "walk", blendTicks: 4 }`。动画别名由 `client.animations` 关联到剪辑。动作中的 `play` 引用剪辑别名，`timeline` 指定生效的游戏刻。

动画条件支持 `behavior`、`moving`、`speed`、`age`（实体存在时间，秒）、`onGround`、`inWater`、`onFire`、`hurt`、`health`、`elapsed`（状态时间，秒）及 `finished`。构建时解析布尔及数值表达式，基岩编译为 Molang，Java 编译为客户端条件。动画权重也可以写成 TS 数值表达式，例如 `{ clip: "walk", weight: self => Math.min(1, self.speed * 2) }`。`blendTicks` 是离开当前状态时的过渡长度。控制器按声明顺序检查转换条件，每次更新选择第一个符合条件的转换。Java 每个实体实例拥有独立的动画时钟，行为动画还使用同步的服务端状态进入时间。

`client.locators` 的坐标相对于指定骨骼的 pivot，单位是模型像素。几何文件原有的 locators 也可以直接引用。`effects` 在状态进入时触发，动作的 `timeline` 在指定 tick 触发。Java 从渲染器实际应用的骨骼变换计算位置，基岩使用原生 locator。

持续发射器可以直接绑定到动画状态。进入状态时开启，退出时停止发射。`local` 使已经生成的粒子跟随挂点旋转与移动，`world` 则将已生成的粒子留在世界中形成拖尾。使用 `defineParticle` 注册的 steady 粒子即可，源粒子的普通单次播放方式仍然有效。局部空间粒子暂不支持世界碰撞。

## 渲染材质

`client.render.material` 设置基础材质，`client.render.layers` 可叠加独立纹理、指定骨骼范围以及 TS 可见条件。支持不透明、透明裁切、半透明、加法混合、深度写入、背面裁切、动态顶点颜色、UV 缩放与偏移和全亮效果。`variants` 按条件选择第一张匹配的纹理。骨骼可见条件可以放在 `client.render.visibility`。

```ts
render: {
  material: { blend: "cutout", cull: true },
  layers: [{
    texture: "textures/entity/guardian_glow",
    bones: ["core", "arm"],
    material: {
      blend: "additive", emissive: true, depthWrite: false,
      tint: [self => 0.65 + 0.25 * Math.sin(self.age * 6), 0.9, 1, 0.8],
      uv: { offset: [self => self.age * 0.08 % 1, 0] },
    },
    variants: [{ texture: "textures/entity/guardian_hurt", when: self => self.hurt }],
    when: self => self.behavior === "attack",
  }],
}
```

共享模型支持骨骼层级、旋转立方体、box UV 与逐面 UV。Java 支持数值和 TS 动态动画关键帧、前后帧、线性和 Catmull-Rom 插值、循环与保持末帧。Java 材质使用原生 RenderType，基岩使用材质文件与渲染控制器。旧的动画表达式、别名与局部变量可经导入编译；依赖平台专属查询或可变状态的脚本需要对应的 TS 表达式。任意 RenderDragon 着色器与持续空间音频仍具有平台限制。Bedrock 和网易的数据编译使用其原生客户端资源格式，网易的服务端 TS 运行时与行为状态同步仍待接入。

完整示例为 [Winter Sentinel](../examples/entity-visuals/src/guards.mts)。构建后使用 `/summon winter_visuals:sentinel` 生成哨兵，交互或伤害可触发施法。使用 `/summon winter_visuals:frost_guardian` 生成 Boss，交互启动蓄力，再攻击它可观察打断和半血转阶段。
