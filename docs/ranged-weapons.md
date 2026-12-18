# 远程武器与弹射物

`defineProjectile` 注册独立的弹射物实体。弹药、弓、弩和投掷物都使用 `defineItem`，同一个弹射物定义可被多个物品引用。

```ts
import { defineItem, defineProjectile } from "@dec-development/rimeweave/item";
import { world } from "@dec-development/rimeweave/runtime";

const frostShard = defineProjectile({
  id: "frost_shard",
  texture: "textures/item/arrow",
  damage: 7,
  speed: 3,
  gravity: 0.05,
  events: {
    onLaunch({ projectile, source }) {
      world.sendMessage(projectile.typeId + " launched by " + source?.typeId);
    },
    onHitEntity({ target, location }) {
      world.sendMessage(`Hit ${target.typeId} at ${location.x}, ${location.y}, ${location.z}`);
    },
    onHitBlock({ block }) {
      world.sendMessage(block.typeId);
    },
  },
});

const frostArrow = defineItem({
  id: "frost_arrow",
  texture: "textures/item/arrow",
  projectile: frostShard.id,
  allowOffhand: true,
});

const frostBow = defineItem({
  id: "frost_bow",
  texture: "textures/item/bow",
  durability: 500,
  ranged: { kind: "bow", ammunition: frostArrow.id, chargeTicks: 20 },
  events: {
    onChargeRelease({ player, chargedTicks, charge }) {
      world.sendMessage(`${player.name}: ${chargedTicks} ticks, ${charge * 100}%`);
    },
  },
});

const frostCrossbow = defineItem({
  id: "frost_crossbow",
  texture: "textures/item/crossbow",
  ranged: { kind: "crossbow", ammunition: frostArrow.id, chargeTicks: 25 },
});

const throwable = defineItem({
  id: "frost_ball",
  texture: "textures/item/arrow",
  projectile: frostShard.id,
  throwable: { chargeTicks: 15 },
  maxStackSize: 16,
});
```

`throwable: {}` 表示立即投掷，`chargeTicks` 控制蓄力时间；弓默认 20 tick，弩默认 25 tick。弓未充满时按蓄力比例调整发射速度，弩充满后装弹，下次使用发射。弹射物的 `damage` 是碰撞命中的基础伤害，`speed` 是满蓄力的初始速度，`gravity` 是每 tick 的下落加速度。不同游戏引擎的阻力、附魔和伤害计算仍有原生差异。

`onChargeStart` 与 `onChargeRelease` 接收带玩家、物品快照、经过的 tick 数及 0–1 蓄力比例的事件。释放回调报告蓄力动作，独立的弹射物 `onLaunch` 报告发射或生成。命中事件包含弹射物、可选发射者、位置及命中实体或方块的快照。普通自定义弹射物碰撞后消失，目前使用共享贴图的精灵渲染。

Fabric 和 NeoForge 生成物品类、独立 `ThrowableItemProjectile` 实体及客户端渲染器；弩的装填状态写入游戏原生 `ChargedProjectiles` 物品数据。国际基岩使用 `minecraft:projectile`、`minecraft:shooter`、`minecraft:throwable` 及 Script API 原生蓄力和命中通知。网易生成原生抛射物定义及 Python ModSDK 武器逻辑，处理蓄力、弹药扣除、弩装填、发射和耐久。网易当前仅支持数据模式，任意 TS 回调依赖其通用 TS 运行时接入。

- [运行时示例](../examples/ranged-weapons/src/main.mts) 包含蓄力和碰撞回调。
- [四端数据示例](../examples/ranged-weapons-data/src/main.mts) 可编译 Fabric、NeoForge、国际基岩和网易。

加载运行时示例后，可以在游戏中使用 `/give @s winter_ranged:frost_bow`、`/give @s winter_ranged:frost_arrow 32`、`/give @s winter_ranged:frost_crossbow` 和 `/give @s winter_ranged:frost_ball 16` 获取对应物品。数据示例使用 `winter_ranged_data` 命名空间。

原版弓弩的特殊附魔、拾取落地箭矢、专用拉弓模型与完整的原生射击耐久事件仍需要扩展。
