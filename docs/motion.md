# 动作、骨骼动画与材质

动作决定角色什么时候做一件事，动画描述这段时间的姿态，材质描述最后的画面。这三部分可以独立复用。

## 用 TypeScript 编排动画

```ts
import { motion, ai, defineEntity } from "@dec-development/rimeweave/entity";

const breathe = motion.loop(motion.clip(40,
  motion.rotate("head", self => self.lookPitch, self => self.lookYaw, 0),
  motion.scale("core", self => {
    const phase = self.elapsed * Math.PI;
    return 1 + Math.sin(phase) * 0.08;
  }, 1, 1),
  motion.move("arm",
    motion.at(0, 0, 0, 0),
    motion.smooth(20, 0, 0.5, 0),
    motion.smooth(40, 0, 0, 0),
  ),
));

const sentinel = defineEntity({
  id: "sentinel",
  health: 40,
  size: { width: 0.8, height: 1.8 },
  client: {
    geometry: "geometry.sentinel",
    texture: "textures/entity/sentinel",
    clips: { breathe },
  },
  actions: {
    idle: { play: "breathe" },
  },
});
```

时间使用 Minecraft 游戏刻，旋转使用角度，平移使用模型像素，缩放使用相对于原始姿态的倍数。

- `motion.rotate`、`motion.move`、`motion.scale` 操作骨骼。
- `motion.at` 线性插值，`motion.smooth` 使用曲线插值，`motion.step` 在关键点直接切换。
- `motion.cut(12, [0, 0, 0], [90, 0, 0])` 表达关键点两侧不同的姿态，适合瞬间切换骨骼变换。
- `motion.loop` 循环，`motion.hold` 播放后保持最后姿态。
- `motion.particleAt` 和 `motion.soundAt` 编排客户端特效，可指定模型挂点。
- `self.elapsed` 是动画内时间（秒），`self.age` 是客户端实体年龄。还可以读取头部朝向、移动强度、目标、着地、潜行、游泳、使用物品等原生状态。

普通的数值 TS 回调允许条件表达式、常用 Math 函数和局部 const 计算。编译器生成 Java 原生浮点计算或 Bedrock Molang。动态关键帧在 Java 中使用模型自己的复用缓冲区。常量关键帧使用静态数组。

## 多阶段动画控制器

控制器将动画组织成具有独立播放进度的状态机。下面的蓄力、出招、收招可以作为一个动作播放，也可以被另一个控制器使用。

```ts
const combo = motion.controller("windup", {
  windup: {
    play: ["charge"],
    blendTicks: 4,
    transitions: [{ to: "strike", when: self => self.finished }],
  },
  strike: {
    play: ["slash"],
    transitions: [{ to: "recover", when: self => self.finished }],
  },
  recover: { play: ["recover"] },
});

const combat = motion.controller("idle", {
  idle: {
    transitions: [{ to: "attacking", when: self => self.attackProgress > 0 }],
  },
  attacking: {
    play: ["combo"],
    blendTicks: 5,
    transitions: [{ to: "idle", when: self => self.attackProgress === 0 }],
  },
});

// 实体 client 内
// clips: { charge, slash, recover },
// controllers: { combo, combat },
```

- 一个实体可以独立运行多个控制器，例如呼吸、移动、战斗和法术表现。状态的 `play` 可以同时混合多个片段或子控制器。
- 被其他控制器或动作引用的控制器在引用处开始播放，并拥有自己的计时和状态。未被引用的控制器直接在实体客户端运行。
- 转换目标由 TypeScript 检查，转换条件按顺序计算。 `self.finished` 表示当前状态的动画全部至少完成一次，`self.anyFinished` 表示其中至少一个完成。
- 状态的 `blendTicks` 控制离开状态时的混合时长。挂点粒子、音效和时间轴也可以直接声明在状态中。
- 同一个控制器可以通过 `actions.cast.play = "combo"` 与服务端动作绑定。游戏行为仍由动作和实体事件负责。

在数值和条件表达式中，可以使用局部常量、`if` 返回语句、三元表达式以及 `Math.pow`、`Math.sign`、`Math.trunc` 等函数。基岩端自动生成 Molang，Java 端生成对应的原生数值计算。

## 材质

```ts
import { surface } from "@dec-development/rimeweave/entity";

const magicGlow = surface.material(
  surface.glow(),
  surface.doubleSided(),
  surface.color(s => 0.7 + Math.sin(s.age * 4) * 0.3, 0.95, 1, 0.9),
  surface.offsetTexture(s => (s.age * 0.1) % 1, 0),
  surface.scaleTexture(2, 1),
);
```

材质可应用在实体表面或指定骨骼的渲染层。混合、光照、透明度、UV 变换、深度写入和背面裁切统一生成原生渲染状态。渲染层也可以根据实体状态选择贴图和可见骨骼。

任意 GPU 着色程序受游戏渲染引擎限制。国际基岩的普通资源包使用 RenderDragon 提供的原生材质和着色器，不能直接加载跨平台自定义 GLSL。可移植的视觉效果通过上述材质组合和骨骼动画表达。

## 玩家动作

```ts
import { definePlayerAnimation, motion } from "@dec-development/rimeweave/entity";

const salute = definePlayerAnimation("salute", motion.clip(24,
  motion.rotate("rightArm",
    motion.at(0, 0, 0, 0),
    motion.smooth(8, -80, 0, 0),
    motion.at(18, -80, 0, 0),
    motion.smooth(24, 0, 0, 0),
  ),
));

// player 来自统一运行时
player.playAnimation(salute);
player.stopAnimation();
```

玩家骨骼使用 `head`、`body`、`rightArm`、`leftArm`、`rightLeg`、`leftLeg`。编译器映射为实际平台的模型部件名称。第三人称叠加在原生玩家姿态上，Java 第一人称使用相同动作变换手臂和手持物品。技能的游戏事件、粒子和音效可在玩家的动作脚本时间轴中调度。

Fabric 和 NeoForge 通过原生网络包同步玩家动作，基岩使用原生 playAnimation。网易规则模式支持使用 `firstSeen` 或 `every` 中的 `player.playAnimation(salute)` 触发原生播放命令；任意 TS 游戏运行时仍待接入。

[实体动画示例](../examples/entity-visuals/src/frost.mts)包含动态骨骼、材质及特效。[玩家动作示例](../examples/entity-visuals/src/player-animation.mts)在玩家开始潜行时播放动作。

## 导入已有动画

Blockbench/Snowstorm 资源放入共享 assets。编译器同时识别现代骨骼模型格式和旧版 geometry 命名格式。旧客户端实体定义可以放在 `assets/imports/`，在客户端定义引用 `importFrom: "imports/old.entity.json"`。构建器读取动画别名、粒子和声音别名以及初始化、逐帧变量声明。导入元数据仅用于编译。

旧的数值和 Molang 骨骼关键帧、标量缩放、常用查询、临时变量、前后关键帧和动画粒子、音效事件可以直接经过兼容编译路径。对旧客户端依赖的自定义数据可声明 `client.parameters`，用普通 TS 表达式提供它们。还不能自动转换的原生控制器、具有持续可变状态的任意 Molang 脚本和专属查询会报告具体表达式或资源名。
