# 物品行为与模型

通过 `defineItem` 可以把物品属性和事件绑定放在同一个 TS 声明中。构建器将数据属性注册为各游戏的原生物品组件，回调由运行时执行。

## 食物与使用

```ts
import { defineItem } from "@dec-development/rimeweave/item";
import { world } from "@dec-development/rimeweave/runtime";

export const stew = defineItem({
  id: "frost_stew",
  texture: "textures/item/stew",
  maxStackSize: 1,
  food: {
    nutrition: 6,
    saturationModifier: 0.6,
    alwaysEdible: true,
    convertsTo: "minecraft:bowl",
  },
  use: { durationTicks: 24, animation: "eat", cooldownTicks: 40 },
  events: {
    onConsume({ player }) {
      world.sendMessage(player.name + " finished the stew");
    },
  },
});
```

`food` 设置饥饿值恢复、饱和度、满饥饿值时能否食用以及食用后留下的原版物品。默认食用时长为 32 tick。普通物品可设置 `use.durationTicks` 实现长按使用，或保留即时使用，`cooldownTicks` 表示冷却时长。可以选择 `eat`、`drink`、`bow`、`block`、`crossbow` 等原生使用动画。

`beforeUse` 可同步取消使用，`onUse`、`onUseComplete`、`onConsume` 分别绑定原生使用、完成计时使用与成功食用事件。确认消耗由游戏本身处理。

## 装备

```ts
export const helmet = defineItem({
  id: "frost_helmet",
  texture: "textures/item/helmet",
  durability: 220,
  equipment: {
    slot: "head",
    protection: 3,
    enchantability: 12,
    texture: "textures/armor/frost",
    geometry: "models/armor/frost_helmet.geo.json",
  },
  events: {
    onEquip({ player, slot }) {
      world.sendMessage(player.name + " equipped " + slot);
    },
    onUnequip({ player }) {
      world.sendMessage(player.name + " removed the helmet");
    },
  },
});
```

四个盔甲部位使用 `head`、`chest`、`legs` 与 `feet`，副手饰品使用 `equipment: { slot: "offhand" }`。装备默认堆叠上限为 1。盔甲防御、耐久和附魔能力通过原生盔甲类型或 wearable 组件完成。Java 与网易支持额外的护甲韧性与击退抗性，当前国际基岩目标缺少对应的数据属性。

穿戴回调检测真实装备槽的类型变化。初次观察和重新加入服务器时建立装备状态基线，之后穿上、取下或替换装备才触发相应事件。耐久变化不会重复触发穿戴回调。仅注册穿戴监听的装备槽参与检查，检测频率为每 tick。

## 共享模型

普通物品的 `texture` 为图标。可使用 `model` 引用 Blockbench 导出的共享 Bedrock geometry 模型和对应贴图。

```ts
model: {
  geometry: "models/item/focus.geo.json",
  texture: "textures/item/focus_model",
}
```

穿戴时使用独立的 `equipment.texture` 和可选的 `equipment.geometry`。省略 geometry 时使用标准人形盔甲网格。自定义头盔等可以直接使用同一份几何模型，基岩和网易生成 attachable，Fabric 和 NeoForge 编译并注册原生客户端盔甲模型。

Java 物品模型支持静态骨骼和立方体、箱式或逐面 UV，以及单轴 ±22.5°、±45° 立方体旋转。Java 穿戴模型支持人形骨骼锚点 `head`、`body`、`rightArm`、`leftArm`、`rightLeg`、`leftLeg`、子骨骼、箱式 UV、镜像和旋转。穿戴模型由原生人形模型姿势驱动。自定义独立动画与非立方体网格仍有待扩展。

所有纹理和几何文件放在 `assets/`。完整四件套盔甲、食物、蓄力物品、副手饰品及两种立体模型见 [examples/items](../examples/items/src/main.mts)。

网易 rules 模式可编译物品和模型数据，TS 回调仍需网易运行时。网易旧食品格式只支持六档饱和度系数，分别为 0.1、0.3、0.6、0.8、1 和 1.2。

工具类型、挖掘等级、攻击属性、材料修复、耐久读写与工具回调见 [工具与武器](tools.md)。

远程武器、弹药、投掷物与弹射物注册见[远程武器与弹射物](ranged-weapons.md)。
