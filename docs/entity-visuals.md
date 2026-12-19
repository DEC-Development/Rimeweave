# 实体模型与动画

Rimeweave 的实体视觉定义由共享骨骼模型、动画剪辑、客户端动画控制器、行为状态的动画姿态、挂点和渲染材质组成。模型与动画资源可以从 Blockbench 导出到 `assets/models` 和 `assets/animations`，TypeScript 实体定义负责将它们与实际游戏行为关联。

## 视觉过渡与游戏行为

```ts
const guardian = defineEntity({
  id: "guardian",
  health: 40,
  size: { width: 0.8, height: 1.8 },
  movement: 0.22,
  client: {
    texture: "textures/entity/guardian",
    geometry: "geometry.guardian",
    animations: {
      idle: "animation.guardian.idle",
      walk: "animation.guardian.walk",
      attack: "animation.guardian.attack",
    },
    controller: {
      initial: "idle",
      states: {
        idle: {
          play: ["idle"],
          blendTicks: 4,
          transitions: [{ to: "walk", when: self => self.moving }],
        },
        walk: {
          play: ["walk"],
          blendTicks: 4,
          transitions: [{ to: "idle", when: self => !self.moving }],
        },
      },
    },
    locators: {
      hand: { bone: "arm", offset: [0, -8, 0] },
    },
  },
  stateMachine: {
    initial: "idle",
    states: {
      idle: { behaviors: [ai.wander(3)] },
      attack: {
        after: { ticks: 24, event: "finish" },
        animation: {
          play: ["attack"],
          blendTicks: 5,
          cues: [{ tick: 10, effect: { particle: "my_mod:frost", locator: "hand" } }],
        },
      },
    },
  },
  events: { finish: { to: "idle" }, strike: { to: "attack" } },
  triggers: { hurt: "strike" },
});
```

客户端控制器和行为状态动画可以叠加。连续动作由 `client.controller` 决定，攻击、受伤、施法等业务动作可以直接写在 `stateMachine.states` 的 `animation` 属性中。两个动画如果修改相同骨骼，位移、旋转和缩放贡献会相加。示例中的法术阶段会暂停行走控制器。

动画条件支持 `behavior`、`moving`、`speed`、`age`（实体存在时间，秒）、`onGround`、`inWater`、`onFire`、`hurt`、`health`、`elapsed`（状态时间，秒）及 `finished`。构建时解析布尔及数值表达式，基岩编译为 Molang，Java 编译为客户端条件。动画权重也可以写成 TS 数值表达式，例如 `{ clip: "walk", weight: self => Math.min(1, self.speed * 2) }`。`blendTicks` 是离开当前状态时的过渡长度。控制器按声明顺序检查转换条件，每次更新选择第一个符合条件的转换。Java 每个实体实例拥有独立的动画时钟，行为动画还使用同步的服务端状态进入时间。

## 模型挂点

`client.locators` 的坐标相对于指定骨骼的 pivot，单位是模型像素。几何文件原有的 locators 也可以直接引用。`effects` 在状态进入时触发，`cues` 在状态时间轴的指定 tick 触发。Java 从渲染器实际应用的骨骼变换计算位置，基岩使用原生 locator。

持续发射器可以直接绑定到动画状态。进入状态时开启，退出时停止发射。`local` 使已经生成的粒子跟随挂点旋转与移动，`world` 则将已生成的粒子留在世界中形成拖尾。使用 `defineParticle` 注册的 steady 粒子即可，源粒子的普通单次播放方式仍然有效。局部空间粒子暂不支持世界碰撞。

```ts
animation: {
  play: ["attack"],
  attachments: [
    { particle: frostAura.id, locator: "hand", space: "local" },
    { particle: frostAura.id, locator: "core", space: "world" },
  ],
  cues: [{
    tick: 10,
    effect: { particle: frostPulse.id, locator: "hand" },
    run(entity, cue) {
      entity.data.set("last_attack_tick", cue.tick);
    },
  }],
}
```

行为状态中的 `cues` 可以同时声明视觉效果和服务端 TS 回调，也可以只声明 `run`。回调以 20 TPS 的游戏状态时间轴为准，每次进入状态重新计时，时间轴提前退出时取消未来回调。Java 实体计时器和基岩原生实体事件负责驱动回调，允许客户端动画与真实游戏行为关联。客户端视觉控制器的 `cues` 仍只执行视觉效果。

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

共享模型支持骨骼层级、旋转立方体、box UV 与逐面 UV。Java 支持数值动画关键帧、前后帧、线性和 Catmull-Rom 插值、循环与保持末帧。Java 材质使用原生 RenderType，基岩使用材质文件与渲染控制器。复杂 Molang 动画脚本、自定义着色器及持续空间音频暂未统一。Bedrock 和网易的数据编译使用其原生客户端资源格式，网易的服务端 TS 运行时与行为状态同步仍待接入。

完整示例为 [Winter Sentinel](../examples/entity-visuals/src/main.mts)。构建后使用 `/summon winter_visuals:sentinel` 生成实体，交互或伤害可触发施法姿态、发光层和手部粒子。
