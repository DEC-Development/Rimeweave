# 物品、方块与实体

先给对象一个稳定的身份，再描述它在游戏中的表现。铁锤是一种物品，玩家手里的那把铁锤是一个实例。配方引用前者，使用事件操作后者。

```ts
import { item } from "@dec-development/rimeweave/item";
import { block } from "@dec-development/rimeweave/block";
import { entity } from "@dec-development/rimeweave/entity";

const crystal = { name: "霜晶", texture: "textures/blocks/crystal" } as const;

export const shard = item("shard", {
  base: crystal,
  name: "霜晶碎片",
  onUse(self, player) {
    player.sendMessage(`手里有 ${self.count} 个碎片`);
  },
});

export const lamp = block("lamp", {
  base: crystal,
  name: "霜晶灯",
  state: { power: [0, 1, 2, 3] },
  render(self) {
    return { light: self.state.power * 5 };
  },
  onInteract(self) {
    self.state.power = (self.state.power + 1) % 4;
  },
});

const smallSpirit = { health: 20, size: { width: 0.6, height: 1 } } as const;
export const spirit = entity("spirit", {
  base: smallSpirit,
  name: "霜灵",
  on: {
    interact(self) { self.playSound("minecraft:random.orb"); },
  },
});
```

## 共同的定义

`item(id, options)`、`block(id, options)`、`entity(id, options)` 共享资源身份、名称、文档和模板继承。三者都是有类型的资源引用，可以直接传给接受相应资源的配方、掉落和生成接口。身份由定义的种类和局部 ID 确定。修改 `name` 不会改变 ID。实体名称可用于 Wiki 标题，游戏内的实体本地化仍由资源包提供。先声明引用时，也可将同类的 `itemRef`、`blockRef`、`entityRef` 作为首参，例如 `item(seedRef, { name: "种子", texture: "textures/items/seed" })`。

一个模板是普通的只读对象，无需注册。`base` 先复制模板字段，再应用当前定义，最后使用首参确定 ID。覆盖以整个字段为单位，包括嵌套对象和回调。要合并其中的字段，使用 TypeScript 展开语法。共享模板不保存某个实例的进度，也不会单独生成资源。

| 位置 | 写法 | 含义 |
| --- | --- | --- |
| 定义 | `name`, `wiki`, `base` | 作者给出的名称、说明和共用设置 |
| 有限状态 | `state`, `self.state` | 列表首项为默认值，方块写入原生状态，物品和实体使用各自的实例存储 |
| 实例数据 | `data`, `self.data` | 物品和方块的自定义字段，实体保留自己的数据存储接口 |
| 表现 | `render(self)` | 从方块状态计算贴图、选框、亮度等属性 |
| 条件 | `when: self => self.state.power > 0` | 某条方块变体何时生效，实体动画沿用动画上下文 |
| 行为 | `onUse`, `onInteract`, `onRandomTick`, `on`, `actions` | 事件和动作操作各自的实例 |

定义在静态导入的模块顶层创建。配方使用 `shard`，不要拼接项目命名空间。普通事件回调可以调用项目函数。事件参数和可写能力以各领域 SDK 类型为准，破坏前事件使用可取消的事件快照。

## 实例、派生值和行为组合

事件中的 `self.definition` 指向定义。`state` 列出可选值，`data` 保存开放的进度数据，`computed` 每次读取时根据当前值计算，不写入存档。派生函数应保持只读。下面的物品先记录使用次数，再切换档位并读取新功率。

```ts
export const wand = item("wand", {
  name: "调光杖",
  texture: "textures/items/wand",
  state: { level: [0, 1, 2] },
  data: { uses: 0 },
  computed: { power: self => self.state.level * 5 },
  traits: [{ onUse(self) { self.data.uses++; } }],
  onUse(self, player) {
    self.state.level = (self.state.level + 1) % 3;
    player.sendMessage(`功率 ${self.computed.power}，使用 ${self.data.uses} 次`);
  },
});
```

可复用的事件放在模块顶层的普通对象里，传给 `traits` 数组。先执行 `base.traits`，再按顺序执行本地 `traits`，最后调用定义上的事件。普通模板字段继续按浅覆盖处理。物品与方块的异步动作会等待前一个钩子完成，出错会中止后续步骤。实体使用 `traits: [{ on: { ... } }]`，原生 AI 继续使用 `behaviors`。实体的动作决策留给定义上的 `on`，共享钩子负责同步更新状态。

- 物品的 `onUse`、`onUseOnBlock`、`onHitEntity` 和 `onMineBlock` 收到可写实例。装备和消耗通知仍提供快照。带状态或实例数据的物品只能单件堆叠。
- 方块的 `onInteract(self, player, event)` 可通过 `event.item?.is("minecraft:bone_meal")` 判断主手物品，调用 `event.item.consume()` 消耗一个，创造模式免消耗。空手时 `event.item` 为 `undefined`。
- 实体声明 `state` 后，事件中可用 `self.state` 访问有限状态。原生动作名仍可在决策回调第二个参数中读取。未声明时保留原生 `self.state` 字符串。物品和实体的状态存储使用 `rw_state_` 前缀，项目数据请避开这些键。
- 项目可将仅依赖状态的规则提取为普通 TypeScript 函数。库存、计时、世界读写等宿主操作放在交互或事件中。

## 从状态计算外观

同一个阶段只写一次。下面的作物用三组宽高描述三个阶段。纹理由阶段推导，居中的选择框以方块左下角为原点，单位为像素。

```ts
const sizes = [[6, 3], [8, 9], [14, 16]] as const;
export const pepper = block("pepper", {
  name: "辣椒",
  state: { stage: [0, 1, 2] },
  computed: { mature: self => self.state.stage === 2 },
  render(self) {
    const stage = self.state.stage;
    const width = sizes[stage][0];
    const height = sizes[stage][1];
    return {
      texture: `textures/blocks/pepper_${stage}`,
      selection: {
        from: [8 - width / 2, 0, 8 - width / 2],
        to: [8 + width / 2, height, 8 + width / 2],
      },
    };
  },
  variants: [{ when: self => !self.computed.mature, drop: "none" }],
  onRandomTick(self) {
    if (!self.computed.mature && Math.random() < 0.2) self.state.stage++;
  },
});
```

`render` 负责计算属性，`when` 适合额外的条件覆盖。先应用基本属性和 `render`，再按声明顺序应用命中的变体，后写的同名属性优先。省略基础贴图时，初始状态的 `render` 必须给出贴图。状态组合上限为 256。构建器解析只读表达式，包括局部常量、静态数组索引、模板字符串、算术、比较、逻辑运算和三元选择。可在同一模块中提取纯函数，参数使用简单标识符，函数体可写 `const`、`if`、`else`、`return`，支持 `Math.min/max/round/floor/ceil`。把随机数、世界读取和写操作放在事件中。非法状态值会在写入前报错，修改单个字段会保留其他状态。

## 迁移现有项目

保留局部 ID 和状态键。例如旧存档的 `growth_stage` 仍叫 `growth_stage`。将 `defineBlock({ id, displayName, states, ... })` 写为 `block(id, { name, state, ... })`。旧 `define*` 入口仍可读取原定义。原有基于 `self.data` 的动态渲染保留原路径。有限状态渲染可读取 `self.state` 和仅依赖这些状态的 `self.computed`，不会分配额外的外观状态。实体动作和物品回调继续使用原有类型。

物品贴图与实体动画仍使用各自的表现接口。声明阶段支持静态对象与受限的纯函数，普通游戏回调在运行时执行。
