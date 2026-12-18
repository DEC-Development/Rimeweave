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

原版各引擎的寻路、目标距离、随机概率和行为时间存在细节差异，统一接口给出相同的行为意图和控制关系。

## 原生决策条件

`when` 接收普通 TS 布尔表达式。支持 `self.health`、`self.hasTarget`、`self.inWater`、`self.daytime`、`self.onFire`、`self.onGround`，以及比较、逻辑组合、取反和静态数值常量。

```ts
ai.meleeAttack(2, {
  when: ({ daytime, health, onFire }) => !daytime && health >= 5 && !onFire,
})
```

编译器解析 TS 语法树。Java 条件在原生 Goal 的 eligibility 与 continuation 中执行，基岩条件由 native filters 和环境传感器控制组件组的启停。目标选择可使用原生候选目标过滤器。任意 JS 函数调用、可变外部变量仍不能编译为原生条件。

只有在玩法阶段确实需要切换时使用 `stateMachine`。正常游荡和观察由原生行为自行决策，无需用计时器切换 idle/walking。

## 示例

[entity-ai](../examples/entity-ai/src/entities.mts) 包含三个完整生物。守卫在低生命值时撤退，群居生物会繁殖、跟随和避狼，夜行生物使用昼夜环境作战。它们由四端数据编译及原生注册，因此使用 rules 模式，无需 JS 或网易 TS 运行时。

构建命令为 `node lib/cli.mts build --project examples/entity-ai`。可在对应游戏中通过 `/summon entity_ai:guardian`、`/summon entity_ai:herdwisp`、`/summon entity_ai:nightwatch` 创建生物。

参考 [Bedrock AI 组件](https://learn.microsoft.com/en-us/minecraft/creator/documents/entitybehaviorcomponents)、[环境传感器](https://learn.microsoft.com/en-us/minecraft/creator/documents/entitycomponentsguide) 和 [Java 1.21.1 GoalSelector](https://mappings.xhyrom.dev/1.21.1/net/minecraft/world/entity/ai/goal/goalselector)。
