# 远程武器与弹射物

`defineProjectile` 注册独立的弹射物实体。弹药、弓、弩和投掷物都使用 `item`，把 `defineProjectile` 返回的对象传给物品的 `projectile` 字段，多个物品可以共用它。弓弩的 `ranged.ammunition` 填弹药物品的 ID。

```ts
import { item, defineProjectile } from "@dec-development/rimeweave/item";
import { world } from "@dec-development/rimeweave/runtime";

const frostShard = defineProjectile({
  id: "frost_shard",
  texture: "textures/item/arrow",
  damage: 7,
  speed: 3,
  gravity: 0.05,
  onLaunch({ projectile, source }) {
    world.sendMessage(projectile.typeId + " launched by " + source?.typeId);
  },
  onHitEntity({ target, location }) {
    world.sendMessage(`Hit ${target.typeId} at ${location.x}, ${location.y}, ${location.z}`);
  },
  onHitBlock({ block }) {
    world.sendMessage(block.typeId);
  },
});

const frostArrow = item("frost_arrow", {
  texture: "textures/item/arrow",
  projectile: frostShard,
  allowOffhand: true,
});

const frostBow = item("frost_bow", {
  texture: "textures/item/bow",
  durability: 500,
  ranged: { kind: "bow", ammunition: frostArrow.id, chargeTicks: 20 },
  onChargeRelease(self, player, { chargedTicks, charge }) {
    world.sendMessage(`${player.name}: ${chargedTicks} ticks, ${charge * 100}%`);
  },
});

const frostCrossbow = item("frost_crossbow", {
  texture: "textures/item/crossbow",
  ranged: { kind: "crossbow", ammunition: frostArrow.id, chargeTicks: 25 },
});

const throwable = item("frost_ball", {
  texture: "textures/item/arrow",
  projectile: frostShard,
  throwable: { chargeTicks: 15 },
  maxStackSize: 16,
});
```

`throwable: {}` 表示立即投掷，`chargeTicks` 控制蓄力时间；弓默认 20 tick，弩默认 25 tick。弓未充满时按蓄力比例调整发射速度，弩充满后装弹，下次使用发射。弹射物的 `damage` 是碰撞命中的基础伤害，`speed` 是满蓄力的初始速度，`gravity` 是每 tick 的下落加速度。不同游戏引擎的阻力、附魔和伤害计算仍有原生差异。

`onChargeStart` 与 `onChargeRelease` 依次接收物品快照、玩家和事件。第三个参数提供经过的 tick 数和 0–1 的蓄力比例。释放回调报告蓄力动作，独立的弹射物 `onLaunch` 报告发射或生成。命中事件包含弹射物、可选发射者、位置及命中实体或方块的快照。普通自定义弹射物碰撞后消失，目前使用共享贴图的精灵渲染。

Fabric 和 NeoForge 生成物品类、独立 `ThrowableItemProjectile` 实体及客户端渲染器；弩的装填状态写入游戏原生 `ChargedProjectiles` 物品数据。国际基岩使用 `minecraft:projectile`、`minecraft:shooter`、`minecraft:throwable` 及 Script API 原生蓄力和命中通知。网易生成原生抛射物定义及 Python ModSDK 武器逻辑，处理蓄力、弹药扣除、弩装填、发射和耐久。网易当前仅支持数据模式，任意 TS 回调依赖其通用 TS 运行时接入。

- [运行时示例](../examples/items/src/ranged-weapons.mts) 包含蓄力和碰撞回调。
- [四端数据示例](../examples/workshop-data/src/ranged-weapons.mts) 可编译 Fabric、NeoForge、国际基岩和网易。

加载运行时示例后，可以在游戏中使用 `/give @s winter_items:frost_bow`、`/give @s winter_items:frost_arrow 32`、`/give @s winter_items:frost_crossbow` 和 `/give @s winter_items:frost_ball 16` 获取对应物品。数据示例使用 `winter_workshop_data` 命名空间。

## 多种弹药与拉弦贴图

弓弩默认使用原版箭。`ammunition` 可以填写本地弹药 ID、`"minecraft:arrow"` 或一组按优先级排列的弹药。弩装填时记住实际消耗的弹药，发射时无需再次寻找弹药。下例沿用上面的 `frostArrow`，优先消耗霜箭。

```ts
item("sunlight_crossbow", {
  texture: "textures/item/sunlight_crossbow",
  durability: 1024,
  ranged: {
    kind: "crossbow",
    ammunition: [frostArrow.id, "minecraft:arrow"],
    chargeTicks: 30,
    appearance: { pulling: 4, loaded: true },
  },
});
```

将对应的 `_pulling_1.png` 至 `_pulling_4.png` 和 `_loaded.png` 放在基础贴图旁即可。也可显式传入拉弦帧数组及装填贴图路径。Java 生成模型属性和覆盖模型，国际基岩生成原生附着物与渲染控制器，网易通过同步装填状态驱动附着物。

弹射物的 `igniteTicks` 控制命中后的燃烧持续时间，`damageGrowth` 控制飞行过程中的伤害按几何级数增长。例如 `{ multiplier: 1.25, steps: 6 }` 从基础伤害 25 依次增长到 95。

[冬诗重弩与日光弩示例](../examples/winter-crossbows) 提供四端共享资源及定义。Java 使用原生弩装填数据和持弩姿势，支持原版箭的拾取和快速装填附魔。更多特殊附魔以及自定义弹射物的原生拾取行为仍需各端扩展。
