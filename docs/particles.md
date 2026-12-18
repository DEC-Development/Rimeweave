# 粒子系统

## SDK

在入口或入口导入的任意 TS 模块中使用类型化定义和普通 TypeScript 数值表达式。下面使用 `src/snow.mts` 举例。

```ts
import { defineParticle } from "@dec-development/rimeweave/particles";

export const snow = defineParticle("my_mod:snow", { scale: 1 }, {
  texture: "textures/particle/snow",
  emitter: { rate: { kind: "instant", count: 40 } },
  particle: {
    lifetime: () => 1 + Math.random(),
    appearance: {
      size: [
        ({ vars, particle }) => vars.scale * (1 - particle.age / particle.lifetime),
        ({ vars, particle }) => vars.scale * (1 - particle.age / particle.lifetime),
      ],
    },
  },
});

```

构建器从应用的模块导入关系中自动发现 `defineParticle` 声明，无需配置粒子文件或维护注册数组。在游戏逻辑中直接引用定义：

```ts
import { particles } from "@dec-development/rimeweave/runtime";
import { snow } from "./snow.mts";

particles.spawn(snow, { dimension: "overworld", x: 0, y: 80, z: 0 }, { scale: 1.5 });
```

变量名称、数值类型和默认值由 `defineParticle` 的第二个参数推导；调用时可覆盖其中部分数值，未知字段会在类型检查时报错。对于编辑器导出的旧粒子，可继续使用 `particles.spawn("my_mod:snow", position, { scale: 1.5 })`。

粒子标识符为命名空间格式，位置使用统一的三维坐标与维度联合类型。该调用在服务端发出播放请求，Java 使用原生粒子同步机制通知客户端，粒子的运动、寿命和渲染在客户端计算。

## 资源与编译

TS 表达式在构建阶段转换成与平台无关的表达式树。基岩后端把表达式树编译为 Molang 并生成资源 JSON，Java 后端直接生成原生客户端求值代码。支持普通数值运算、条件表达式、标准 `Math` 函数、粒子随机数、年龄和寿命。表达式回调应由一个数值表达式或单条 `return` 组成。例如 `() => baseSpeed + wind * Math.random()` 可以直接读取外部数值。数字字面量常量可在编译时折叠，其他外部数值在每次播放时读取并通过隐藏变量传给客户端。显式 `vars` 仍可用于有名称和默认值的外部数据。任意函数调用与有副作用的语句不属于粒子表达式。

外部变量只是每次播放时的数值数据。基岩使用 `MolangVariableMap.setFloat`，Java 使用原生粒子 `ParticleOptions` 的编码器及网络编码器，在客户端还原数据。两种后端均执行构建阶段确定的表达式。

项目的 `assets/particles` 也可存放 Snowstorm 导出的 JSON 文件，贴图统一放入 `assets/textures`，引用路径相对于 `assets/`。构建器自动生成基岩资源包 manifest。旧 Molang 资源通过专门的解析器导入 Java 表达式树，基岩可直接加载原生资源。网易规则项目可以打包原生资源与数据，统一 TS 粒子播放 API 仍需要网易 TS 运行时。

Java 当前覆盖以下组件和表达式：

- 瞬时与持续发射器，一次性寿命，点、球形和盒形发射器，向内、向外或自定义方向。
- 粒子寿命、初始速度、线性加速度和阻力、方块碰撞及反弹。
- Billboard 矩形尺寸、面向摄像机和绕 Y 轴朝向、普通 UV 与 Flipbook 贴图动画。
- `particles_alpha`、`particles_blend`、`particles_opaque`，RGBA、颜色渐变与光照。
- 数字算术、比较、条件表达式，常用数学函数，粒子年龄、寿命和独立随机变量。

Java 暂未支持循环发射器、曲线、Molang 多语句和更多方向性 billboard 模式，以及自定义材质和事件级联。遇到不支持的组件时，构建会报告粒子文件路径和对应组件。单个 Java 发射器的活动粒子上限为 4096，以适应客户端粒子引擎的容量。

参考 [Bedrock 粒子组件](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/particlesreference/particlesintroduction?view=minecraft-bedrock-stable) 与 [NeoForge 1.21.1 粒子注册](https://docs.neoforged.net/docs/1.21.1/resources/client/particles/)。

## 示例

`examples/particles` 包含瞬发雪花与持续喷泉，使用同一套粒子资源构建 Java 和国际基岩版本。进入示例世界后前往主世界 `(0, 80, 0)` 附近即可观察周期性播放的效果。构建命令为 `node lib/cli.mts build --project examples/particles`。
