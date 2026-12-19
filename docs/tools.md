# 工具与武器

工具类别、材料等级、挖掘效率、攻击伤害、耐久、修复及事件由同一个 TS 物品定义声明。

```ts
import { defineItem } from "@dec-development/rimeweave/item";
import { items, world } from "@dec-development/rimeweave/runtime";

export const frostPickaxe = defineItem({
  id: "frost_pickaxe",
  texture: "textures/item/pickaxe",
  tool: {
    kind: "pickaxe",
    tier: "iron",
    miningSpeed: 9,
    enchantability: 18,
  },
  weapon: { attackDamage: 5 },
  durability: 400,
  repair: { items: ["minecraft:iron_ingot"] },
  beforeMine(event) {
    if (event.block.y < -32) event.cancel();
  },
  onMineBlock(item, player, { block }) {
    world.sendMessage(block.typeId);
  },
  onDurabilityChange(self, player, { previousRemaining, remaining }) {
    world.sendMessage(`${previousRemaining} → ${remaining}`);
  },
  onBreak(self, player) {
    world.sendMessage(player.name + "'s pickaxe broke");
  },
});
```

## 原生工具能力

`tool.kind` 支持镐、斧、铲、锄、剑。单独声明 `weapon` 会生成剑类近战武器。材料等级可选木、石、铁、钻石、金和下界合金，对应 `wood`、`stone`、`iron`、`diamond`、`gold`、`netherite`。省略等级时使用铁等级。

材料等级提供默认耐久、挖掘速度、附魔能力和可修复材料。这些属性可单独覆盖。工具挖掘速度作用于游戏识别为该工具有效的方块。不同版本游戏原生识别的方块分类和攻击冷却存在差异。攻击伤害使用未计算暴击、附魔、护甲和冷却的基础近战生命值，在 Java 与国际基岩换算为相对于玩家基础攻击的加成；网易映射到 ModSDK 的攻击伤害字段。

Java 生成原生工具子类、材料 Tier、攻击属性和包含该物品的 vanilla item tag。国际基岩使用 digger、damage、enchantable 及工具等级标签。网易使用 netease:weapon。

## 耐久和修复

`durability` 表示最大耐久；`wear.onHit` 与 `wear.onMine` 分别表示成功攻击与成功破坏方块时，在耐久附魔生效前的消耗量。普通工具默认攻击消耗 2 点、挖掘消耗 1 点，剑相反。SDK 在基岩数据包中注册自定义组件补齐挖掘损耗，并避免叠加原生攻击损耗。创造模式和耐久附魔仍遵循游戏行为。

`repair.items` 声明有效的铁砧材料。Java 和国际基岩的每份材料恢复最大耐久的四分之一，取整后至少恢复一点。未声明时工具使用材料等级的默认修复材料。网易旧版武器定义的修复材料由等级决定，因此任意自定义材料、改变原生消耗成本或下界合金等级的材料修复在网易构建时会报告不支持。

脚本也能查询手中物品和修改真实耐久，不需要解析命令结果。

```ts
const held = items.getHeld(player);
const remaining = held?.durability?.remaining;
const restored = items.repairHeld(player, 20, "offhand");
const spent = items.damageHeld(player, 2);
```

两个修改方法返回实际发生的变化量。副手受游戏限制时可在物品声明中添加 `allowOffhand: true`。脚本修改针对当前模组注册的物品。

## 事件

- `beforeMine` 在玩家持有该工具、服务器即将破坏方块时触发，可以同步取消。
- `onMineBlock` 和 `onHitEntity` 依次传入手持物品、玩家和事件。用第三个参数读取方块或目标实体快照。
- `onDurabilityChange` 提供实际变化前后的剩余耐久、最大耐久及原因。
- `onBreak` 在工具真实损坏消失时触发，剩余耐久为 0。
- `onRepair` 在通过 SDK 的 `items.repairHeld` 成功恢复耐久时触发。独立铁砧操作的完成事件仍有待统一。

这些耐久事件覆盖工具的攻击、挖掘和 SDK 主动修改；原生护甲受击、经验修补和铁砧操作的统一监听仍需扩展。NetEase 的物品注册、攻击、挖掘及原生等级修复可以使用数据模式，TS 事件桥接仍待接入。

[完整回调示例](../examples/items/src/tools.mts) 展示三端运行时。 [四端数据示例](../examples/workshop-data/src/tools.mts) 展示不带脚本回调的原生工具构建。
