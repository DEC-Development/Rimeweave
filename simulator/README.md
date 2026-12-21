# Rimeweave Simulator

独立、可单步推进的体素模拟器。核心不依赖浏览器、Minecraft 客户端或框架 CLI。使用 Node.js 22.18+ 或支持 ES2022 的浏览器与打包工具。

在框架仓库执行 `npm run simulator`，把 `dist/dec-development-rimeweave-simulator-0.1.0.tgz` 复制到调试器项目再执行 `npm install ./dec-development-rimeweave-simulator-0.1.0.tgz`。

```js
import { Simulation, VoxelWorld } from "@dec-development/rimeweave-simulator";

const world = new VoxelWorld();
world.setBlock(0, 0, 0, "minecraft:stone");
const sim = new Simulation({ world, spawn: { x: 0.5, y: 1, z: 0.5 } });
const before = sim.snapshot();
sim.step(20);
console.log(sim.tick, sim.player.grounded);
sim.restore(before);
```

在框架源码工作区可直接使用 `@dec-development/rimeweave/simulator`。可选渲染入口为 `@dec-development/rimeweave-simulator/three`，提供 `createTerrain`、`createModel` 与 `createPlayerModel`，需另装 `three@^0.180.0`，TypeScript 用户可添加 `@types/three@^0.180.0`。组件不接管宿主时钟或相机。

## 在渲染循环中使用

`Simulation` 每秒推进 20 个逻辑刻。把相邻两帧间隔的秒数传给 `SimulationClock.advance`，从 `clock.player` 与 `clock.actor(actor)` 读取插值后的位姿。采样使用相邻两个已完成的逻辑刻，有一刻显示延迟。`clock.distance` 是连续的水平路程，可驱动步态。暂停时停止调用 `advance`，镜头仍可转动。

```js
import { SimulationClock, movement } from "@dec-development/rimeweave-simulator";

const clock = new SimulationClock(sim);
function frame(seconds, heading, forward, right) {
  clock.advance(seconds, { ...movement(heading, forward, right), stepHeight: 0.6 });
  return { player: clock.player, actors: sim.actors.map((actor) => clock.actor(actor)) };
}
```

`heading` 以弧度从 +Z 朝 +X 计算。`forward`、`right` 分别表示前进和右移的输入量。`jump`、`sprint`、`sneak` 控制跳跃、疾跑和潜行。调试时若直接调用 `sim.step()`、传送或恢复快照，随后执行 `clock.reset()` 以清除旧的插值起点。

[地图格式和模拟范围](https://github.com/DEC-Development/Rimeweave/blob/main/docs/wiki.md)
