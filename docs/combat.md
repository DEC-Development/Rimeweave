# 伤害与战斗

`defineDamageType` 注册伤害类型和分类。`combat.deal` 统一处理暴击、修正、同步拦截，然后调用对应游戏引擎执行伤害。

```ts
import { defineDamageType } from "@dec-development/rimeweave/combat";
import { combat, events } from "@dec-development/rimeweave/runtime";

const frost = defineDamageType({ id: "frost", category: "magic", cause: "magic" });

combat.beforeDamage.subscribe(event => {
  if (event.target.typeId === "minecraft:villager") event.cancel();
  else if (event.amount > 20) event.setAmount(20);
});

combat.setResistance(target, frost, 0.25);
const result = combat.deal(target, {
  type: frost,
  amount: 12,
  source: attacker,
  critical: { chance: 0.25, multiplier: 1.5 },
});
```

伤害分类为 `physical`、`magic` 和 `other`；`cause` 映射到游戏底层伤害原因。计算顺序为基础伤害、暴击倍率、分类抗性、独立类型抗性、同步 `beforeDamage` 修正，再发起原生伤害。抗性范围 -1 至 1，1 为免疫，负数为易伤。动态抗性通过实体的数据接口持久化。`afterDamage` 与返回值包含计算后的伤害、是否取消、原生操作是否生效及能读取时的实际生命值损失。

自定义生物也可直接定义原生抗性。

```ts
import { entity } from "@dec-development/rimeweave/entity";

const frostDummy = entity("frost_dummy", {
  health: 40,
  size: { width: 0.8, height: 0.9 },
  damageResistance: { fire: 1, projectile: 0.5 },
});
```

Java 为伤害类型生成 `DamageType` 注册数据，使用原生 `DamageSource` 与实体 `hurt`；国际基岩调用原生 `applyDamage` 并使用 `damage_sensor`，网易的数据实体同样使用原生伤害传感器。

## 原生伤害拦截

`combat.beforeDamage` 作用于 `combat.deal` 的主动伤害，回调中的 `cancel()` 不会发起原生伤害。事件参数只能在同步回调期间修改。普通原版攻击使用 `events.entity.hurt.before`，可通过 `supported` 查询前置事件是否真实可用。

Fabric 接入 `ServerLivingEntityEvents.ALLOW_DAMAGE`，NeoForge 接入 `LivingIncomingDamageEvent`，两者可取消原生伤害。国际基岩 1.16.0 Script API 提供伤害后的通知；若底层不暴露前置事件，`supported` 返回 false。网易拥有 ModSDK 的原生伤害事件，TS 回调需要通用运行时接入。冬诗过去使用的伤害后生命值补偿和超额伤害方式不作为框架的取消机制。

[战斗示例](../examples/workshop/src/main.mts)
