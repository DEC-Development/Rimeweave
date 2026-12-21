# 创造物品栏

把“这个东西是什么”和“玩家去哪里找它”分开。一个方块和它对应的物品只占一个目录位置。没有设置位置时，框架保留原来的自动分类。

## 集中排列

在入口中导入目录模块。把已有的 `defineItem` 和 `defineBlock` 返回值按显示顺序传给 `creative.arrange`，不用改注册顺序。模块顶层的目录声明在编译时解析。

```ts
import { creative } from "@dec-development/rimeweave/creative";
import { ore, shard, orb, axe, pick } from "./content.mts";

const winter = creative.tab("winter", "冬境远征", {
  fallback: "materials",
  icon: orb.id,
});
const crystals = creative.group("crystals", "霜晶", { in: winter, order: 10 });
const tools = creative.group("tools", "远征工具", { in: winter, order: 20 });
creative.arrange(crystals, shard, ore, orb);
creative.arrange(tools, pick, axe);
```

每个成员只能安排一次。分组和分页的 `icon` 使用组内成员的本地 ID，默认取排序后的第一项。同组声明共用一个对象，跨文件时直接导入它。

## 在定义旁指定位置

```ts
import { defineItem } from "@dec-development/rimeweave/item";
import { creative } from "@dec-development/rimeweave/creative";

const gear = creative.group("gear", "探险装备", { in: "tools" });
const pick = defineItem({
  id: "ice_pick",
  texture: "textures/item/pickaxe",
  creative: creative.at(gear, 10),
});
defineItem({
  id: "ice_axe",
  texture: "textures/item/axe",
  creative: creative.after(pick),
});
```

| 传给 `creative` 的值 | 作用 |
| --- | --- |
| `"building"`、`"colors"`、`"nature"`、`"functional"`、`"redstone"`、`"tools"`、`"combat"`、`"food"`、`"materials"`、`"spawnEggs"` | 指定逻辑分类 |
| `creative.vanilla("swords")` | 并入已有的原版组，支持的名称见 [VanillaGroup](../sdk/creative.mts) |
| 分页或分组对象 | 直接加入，默认顺序为 0 |
| `creative.at(group, 20)` | 顺序值越小越靠前，同值按声明顺序，数值不代表屏幕格号 |
| `creative.before(ore)`、`creative.after(ore)` | 继承本项目成员的目标位置，也可以传本地 ID。允许连续引用，编译器会拒绝循环、缺失和隐藏的目标 |
| `false` | 保留注册并隐藏创造栏条目。不能用于权限控制 |

## 创造栏大类和翻页

`creative.tab` 定义与建筑、装备、物品和自然同级的大类。`creative.group` 定义大类里的分组。直接把成员交给 `creative.arrange(winter, ...)` 也可以。只声明普通分组时不会生成翻页控件。

国际基岩的经典界面保留原版首页。标签上方两端是翻页按钮，中间显示页码。点右箭头，选中宝珠图标进入“冬境远征”。点左箭头返回。搜索仍由原版处理。

同一大类内的组头与物品按原版顺序连续平铺。收起一组时，后面的格子向前补位。每行按滚动区域的实际可用宽度排满完整格子，组头也占一格。切换完整创造栏与分屏背包时，放不下的格子顺延到下一行。经典界面按至少 5 格宽设计。

国际基岩的 [Crafting Item Catalog](https://learn.microsoft.com/en-us/minecraft/creator/documents/craftingitemcatalogdocumentation) 仅提供四个原生大类。这里用资源包分页，借用原版分类按钮和物品格。`fallback` 决定物品数据存在哪个原版分类，默认 `"materials"` 对应“物品”。同页可用四个不同的原版分类位置，遇到重复位置时续到下一页。原版分类中仍能找到对应的折叠组。

这套 JSON UI 以 1.26.32 经典界面为目标，目前属于实验功能。通过原版悬浮文字识别组名和物品名，重名、名称包含关系、翻译覆盖和其他背包资源包都可能影响筛选。建议使用容易区分的名称。

## 各端如何显示

| 平台 | 分页和组 |
| --- | --- |
| Fabric / NeoForge | 注册独立原生分页。组按顺序连续排列，原版组映射到对应的 Java 标签页，没有基岩的折叠按钮 |
| 国际基岩 | 经典界面通过 JSON UI 翻页，原版分类提供物品数据。自定义组和排序需要 1.21.60 以上，项目可选 1.21.120 或 1.26.32。框架默认 1.21.50 支持简单分类 |
| 网易 | 生成原生分页和分组。自定义组不足两项时直接放在所属分页。组员顺序由列表指定，散项与分组间的相对位置由引擎决定 |

参考[微软物品目录说明](https://learn.microsoft.com/en-us/minecraft/creator/documents/craftingitemcatalogdocumentation)、[网易分组](https://github.com/MCNeteaseDevs/netease-bedrock-wiki/blob/main/mcguide/20-玩法开发/15-自定义游戏内容/12-自定义物品分组.md)和[网易分页](https://github.com/MCNeteaseDevs/netease-bedrock-wiki/blob/main/mcguide/20-玩法开发/15-自定义游戏内容/13-自定义物品分页.md)。
