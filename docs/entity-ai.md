# 生物 AI

通过 `ai` 的类型化函数直接声明行为。优先级数字越小，行为越优先。每种原生行为负责特定控制资源，控制资源不冲突时可以并行。

```ts
import { defineEntity, ai } from "@dec-development/rimeweave/entity";

const retreatHealth = 10;

export const guardian = defineEntity({
  id: "guardian",
  health: 32,
  size: { width: 0.8, height: 0.9 },
  movement: 0.25,
  attackDamage: 5,
  followRange: 20,
  behaviors: [
    ai.float(0),
    ai.retaliate(0),
    ai.nearestTarget(1, { targets: ["zombie", "skeleton"] }),
    ai.avoid(1, {
      targets: ["zombie", "skeleton"],
      distance: 10,
      when: self => self.health < retreatHealth,
    }),
    ai.meleeAttack(2, {
      when: self => self.health >= retreatHealth,
    }),
    ai.wander(5),
    ai.lookAtPlayer(5),
  ],
});
```

## 调度与互斥

目标选择和移动行为独立调度。Fabric 与 NeoForge 使用 Minecraft 的 `targetSelector` 和 `goalSelector`，基岩及网易使用游戏的对应 AI 组件。SDK 保留原生行为执行器、寻路、启动和结束机制。

当高优先级行为满足条件时，它能抢占共享控制资源的低优先级行为。控制资源有 `move`、`look`、`jump`。行为可通过 `controls` 增加独占的控制资源。相同优先级允许独立控制资源并行，冲突的相同优先级在构建时报告错误。网易旧版数据格式采用原生默认控制资源。

| 行为 | 原生用途 |
| --- | --- |
| `float` | 液体中上浮 |
| `panic` | 受到伤害时逃跑 |
| `avoid` | 避开指定生物 |
| `tempt` | 追随持有诱导物品的玩家 |
| `breed` | 繁殖，配合 `breeding.foods` |
| `followParent` | 幼年生物跟随成年同类 |
| `wander` | 随机寻找可到达位置 |
| `lookAtPlayer`、`randomLook` | 观察玩家或周围 |
| `nearestTarget`、`retaliate` | 选择目标、受伤反击 |
| `meleeAttack`、`moveTowardsTarget` | 对当前目标发动近战或靠近 |
| `leapAtTarget`、`lookAtTarget` | 跳向当前目标、持续注视目标 |
| `fleeSun`、`openDoor` | 躲避阳光、允许穿过并开启木门 |
| `summon` | 带施法时间、冷却、目标距离、数量及附近存活数量约束的召唤 |

`nearestTarget` 与 `avoid` 可填写原版家族名称，也可使用通过 Rimeweave 注册的完整实体 ID。Java 匹配原生实体类型，基岩与网易使用对应的原生家族过滤器。`ai.summon` 将召唤作为具有移动和观察互斥资源的行为，Java 由原生 GoalSelector 调度，基岩由 `summon_entity` 组件调度。示例 `ai.summon(1, { entity: "winter_dungeon:wraith", count: 2, castTicks: 20, cooldownTicks: 100, cap: 6 })` 在目标有效时召唤两个生物，并在冷却期间让其他行为接管。

综合示例见 [dungeon](../examples/dungeon/src/main.mts)。

原版各引擎的寻路、目标距离、随机概率和行为时间存在细节差异，统一接口给出相同的行为意图和控制关系。

## 原生决策条件

`when` 接收普通 TS 布尔表达式。支持 `self.health`、`self.hasTarget`、`self.inWater`、`self.daytime`、`self.onFire`、`self.onGround`，以及比较、逻辑组合、取反和静态数值常量。

```ts
ai.meleeAttack(2, {
  when: ({ daytime, health, onFire }) => !daytime && health >= 5 && !onFire,
})
```

编译器解析 TS 语法树。Java 条件在原生 Goal 的 eligibility 与 continuation 中执行，基岩条件由 native filters 和环境传感器控制组件组的启停。目标选择可使用原生候选目标过滤器。任意 JS 函数调用、可变外部变量仍不能编译为原生条件。

需要切换玩法阶段时，在 `actions` 中分别定义各阶段的行为。正常游荡和观察交由原生 AI 决策。

## 自定义行为与骑乘

用 `ai.custom(priority, { id, controls, create })` 定义可执行 TS 行为。`create(entity)` 为每个生物创建独立控制器，提供 `canStart`、`canContinue`、`onStart`、`onTick`、`onStop`。Java 由原生 GoalSelector 调度，国际基岩由 SDK 根据优先级和控制资源调度，并在自定义行为运行时禁用低优先级冲突组件。基岩会在构建期间报告无法一致协调的高优先级原生行为。

`rideable: { seat: [0, 0.95, 0], control: true }` 声明可骑乘生物及其座位。运行时通过 `entity.ride(vehicle)`、`entity.dismount()`、`entity.vehicle` 和 `entity.passengers` 操作乘骑关系。完整代码参见 [自定义目标与骑乘](../examples/custom-entity/src/goals.mts)。网易支持原生骑乘声明，TS 自定义 Goal 需要进一步接入网易运行时。

## 示例

[地牢生物行为](../examples/dungeon/src/behaviors.mts) 包含三个完整生物。守卫在低生命值时撤退，群居生物会繁殖、跟随和避狼，夜行生物使用昼夜环境作战。它们由四端数据编译及原生注册，因此使用 rules 模式，无需 JS 或网易 TS 运行时。

构建命令为 `node lib/cli.mts build --project examples/dungeon`。可在对应游戏中通过 `/summon winter_dungeon:sentinel`、`/summon winter_dungeon:herdwisp`、`/summon winter_dungeon:nightwatch` 创建生物。

参考 [Bedrock AI 组件](https://learn.microsoft.com/en-us/minecraft/creator/documents/entitybehaviorcomponents)、[环境传感器](https://learn.microsoft.com/en-us/minecraft/creator/documents/entitycomponentsguide) 和 [Java 1.21.1 GoalSelector](https://mappings.xhyrom.dev/1.21.1/net/minecraft/world/entity/ai/goal/goalselector)。
