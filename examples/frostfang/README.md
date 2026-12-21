# 霜牙战车 · Frostfang

一个用 Rimeweave 和 TypeScript 编写的单人驾驶战车。底盘靠履带差速转向，炮塔独立追踪驾驶员视线。可以保持直行，同时向车侧开炮。

## 试玩

在基岩版 1.26.32 导入战车的 .mcaddon，给世界启用资源包和行为包。在允许命令的世界执行

```mcfunction
/give @s frostfang:tank_key
```

站在开阔平地面向前方使用钥匙，战车出现在前方四格并尝试让你上车。建议切到第三人称。下车后直接与空车交互即可重新驾驶。

| 操作 | 效果 |
| --- | --- |
| W / S | 前进、倒车，松开减速 |
| A / D | 差速转弯，单独按时两侧履带反转，可原地掉头 |
| 移动视角 | 炮塔跟随视线，每刻最多转 6°，炮管上仰 32°、下俯 10° |
| 车上使用钥匙 | 沿当前炮管方向发射，装填 40 刻，约两秒 |
| 潜行 | 下车 |

## 跟着一次侧射读源码

试着按住 W，向右转动鼠标 90°，然后开炮。留意车身是否继续直行、炮管需要多久转过去、炮弹离膛后会不会跟着鼠标转。

### 1. 为什么车身能一直往前走？

从 [tank.mts](src/tank.mts) 的 `Tank.tick()` 开始。每个游戏刻，车体根据移动输入更新，炮塔根据视角更新。

```ts
const velocity = this.chassis.drive(input?.forward ?? 0, input?.right ?? 0);
hull.rotation = { yaw: this.chassis.yaw, pitch: 0 };
hull.velocity = { ...velocity, y: hull.velocity.y };
```

打开 [drive.mts](src/drive.mts) 的 `Chassis.drive()`。左右履带的平均速度决定前进速度，速度差除以履带间距得到每刻的转角。下面是履带加速到目标值后的三个例子，速度单位为格/刻。

| 输入 | 左履带 | 右履带 | 车体 |
| --- | ---: | ---: | --- |
| W | 0.32 | 0.32 | 直行 |
| W + D | 0.32 | 0 | 绕右侧履带转弯 |
| D | 0.32 | −0.32 | 原地右转 |

### 2. 炮管什么时候对准右边？

同一文件里的 `Turret.aimAt()` 每刻最多转 6°。视角瞬间右转 90°，炮塔需要 15 刻追上。第 5 刻就开火，炮弹只会偏向右侧 30°。在 [model.mts](src/model.mts) 里，炮塔骨骼根据车体与炮塔的角度差转动。

### 3. 为什么开火后可以立刻换目标？

[tank.mts](src/tank.mts) 中的钥匙在开火时读取一次 `vehicle.turret.direction()`。[cannon.mts](src/cannon.mts) 用它算出初速度，此后每刻只更新弹道。先检查炮管有没有被墙挡住，再检查炮弹每一刻经过的整段路径。

直击造成 36 点基础伤害，四格内有衰减溅射，驾驶员和本车免伤。示例不消耗弹药，也不破坏地形。[effects.mts](src/effects.mts) 负责曳光和爆炸粒子。

## 从源码构建

源码依赖 [Rimeweave](https://github.com/DEC-Development/Rimeweave) SDK，需要含有 `motion.turret` 和 `player.movement.input` 的版本。仅试玩时不需要安装 SDK。

使用 Node.js 22.18 或更新版本，把本目录放到 Rimeweave 仓库的 `examples/frostfang`，在仓库根目录运行

```sh
npm ci
node lib/cli.mts build bedrock -p examples/frostfang
```

产物位于 `examples/frostfang/dist/`。将目标换成 `fabric` 或 `neoforge` 可分别构建 Java 版。
