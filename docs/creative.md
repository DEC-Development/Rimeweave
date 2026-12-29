# 创造物品栏

把“这个东西是什么”和“玩家去哪里找它”分开。一个方块和它对应的物品只占一个目录位置。没有设置位置时，框架保留原来的自动分类。

## 集中排列

在入口中导入目录模块。把 `content.mts` 中尚未指定位置的物品和方块定义按显示顺序传给 `creative.arrange`，不用改注册顺序。下例把霜晶矿排在碎片和宝珠之间。模块顶层的目录声明在编译时解析。

```ts
import { creative } from "@dec-development/rimeweave/creative";
import { block } from "@dec-development/rimeweave/block";
import { shard, orb, axe, pick } from "./content.mts";

const winter = creative.tab("winter", "冬境远征", {
  fallback: "materials",
  icon: orb.id,
});
const crystals = creative.group("crystals", "霜晶", { in: winter, order: 10 });
const tools = creative.group("tools", "远征工具", { in: winter, order: 20 });
export const ore = block("frost_ore", {
  name: "霜晶矿",
  texture: "textures/block/crystal",
});
creative.arrange(crystals, shard, ore, orb);
creative.arrange(tools, pick, axe);
```

每个成员只能安排一次。分组和分页的 `icon` 使用组内成员的本地 ID，默认取排序后的第一项。同组声明共用一个对象，跨文件时直接导入它。

## 在定义旁指定位置

```ts
import { item } from "@dec-development/rimeweave/item";
import { creative } from "@dec-development/rimeweave/creative";

const gear = creative.group("gear", "探险装备", { in: "tools" });
const pick = item("ice_pick", {
  texture: "textures/item/pickaxe",
  creative: creative.at(gear, 10),
});
item("ice_axe", {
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

组头与展开的物品连续排列，共用一个滚动区域。完整创造栏和分屏背包分别按 17、7 格换行，触控时分别为 16、6 格。每种布局中一个分组只有一个开关，每个物品只有一个按钮。展开分组会改变后面各组的起始格。每组按列排列，越过右边界的列从下一行左侧接上。分组数量增加时，编译器无需生成每种开合组合。

国际基岩的 [Crafting Item Catalog](https://learn.microsoft.com/en-us/minecraft/creator/documents/craftingitemcatalogdocumentation) 提供四个原生大类。这里用资源包分页，借用原版分类按钮。`fallback` 指定首选的原版分类，默认 `"materials"` 对应“物品”。在 1.26.71 上，框架按顺序每四个自定义大类排一页，先保留各自首选的位置，重复的大类再依次填入空位。物品目录、方块的 `menu_category` 和领取按钮都使用实际分配的位置。其他版本仍在遇到重复位置时换页。

行为包把共用同一原版分类的自定义大类成员连续登记在分类末尾。自定义页面使用成员的贴图，点分组仅切换本地显示，点击物品则通过原版 `recipe_book` 索引领取。不属于自定义大类的普通分组仍使用原版折叠逻辑。

翻页和切换标签决定标题、分组和网格的显示。展开分组、换行和切换触屏布局都不改变领取索引。

在 1.26.71 上，框架将自定义标题、滚动面板和分页状态一起挂在经典界面的 `crafting.recipe_book`。当首页分类的总格数与折叠状态吻合时，框架给原版网格设置固定的 `maximum_grid_items`。展开原版分组后，网格沿用原版的总数绑定，按格号隐藏末尾的分页成员。直接用视图表达式写入 `#maximum_grid_items` 会导致客户端只生成第一格。

搜索和生存模式使用完整的原版网格。若总数不足或框架识别出后面还有其他包的物品，首页保留完整列表。若客户端读不到物品名称，框架仍按本包排在末尾计算，混装时需检查加载顺序。口袋界面复用的 `crafting.tab_content` 不依赖经典界面的控件。

自定义分页中的方块在格号确定时使用原版 `common.item_renderer`。分类按钮、分组图标和动态定位时的格子使用构建阶段从方块模型绘制的图集。图集按方块默认状态选取各面的材质，支持透明像素和旋转的立方体。模型或贴图不可用时，图标回退到已有材质。显式声明的 `inventoryIcon` 仍然优先。

翻页时原版保留当前选中的分类。同一个分类出现在所有分页时，框架保留原版按钮的可见性，只切换图标和内容。若新页面没有当前分类，点击上方图标选择该页分类。连续的同类页面可以直接用箭头切换。左键、右键和快捷移动分别交给原版创造栏的对应操作。

多个包可以向同一原版分类追加物品。框架用原版网格读取本包登记序列前后的物品名称，核对两者间距来定位起点。单个物品只核对自身。建议为物品使用容易区分的名称。

部分客户端无法读取屏幕外的物品名称。面向基岩 1.26 系列构建时，如果项目在原版“物品”类仅登记了自定义分页成员，框架还会核对原版目录末尾的四个折叠组和相邻散项。只有原版前缀与本包成员刚好占满整个分类时，才能用这条规则定位。它与触屏列数无关。遇到多个匹配、越界或无法确定起点时，分组仍可开合，标题左侧的“请用搜索”及数字表示暂停领取和当前原版分类的总格数。

固定整合包可以在资源包 `ui/inventory_screen.json` 的 `crafting` 命名空间下，为 `recipe_book` 设置 `$rw_<项目 ID>_page_<原版分类>_index_start`（实测起点，从 0 算）与同前缀的 `_size`（该分类总格数）。框架只在没有名称匹配且总格数相同时使用这组校准值。多个匹配时仍禁用领取。调整模组、加载顺序或游戏版本后需重新校准，即使总格数没变。通用包应省略这两项。

1.26.71 经典界面以折叠的原版分类为基准。建筑、装备、物品、自然的默认起点分别为 65、50、162、126。未设置 `creative` 的散项会加入首选位置与实际位置都符合其分类的第一个自定义大类末尾。若没有匹配的大类，散项保留在原版分类。显式指定原版分类的成员也保留在原处。例如单装 DEC 时，铁弓排在远程末尾，两个雾境方块排在方块末尾。

1.26.71 只在该类没有额外原生分组、总格数等于起点加成员数且没有相反证据时使用默认格号。每个分组成员的领取按钮直接继承 `crafting.creative_no_coalesce_container_slot_button`，作为 `recipe_book` 集合的子控件，通过 `collection_index` 和 `collection_details` 取得原版点击所需的信息。即使屏幕外的名称尚未读到，总格数符合时也能启用这个按钮。分组头只负责展开和收起。

如果发现名称或原版分组位置不符、总数变化或项目另有校准，框架切回动态定位。无法确定位置时仍可浏览分组，领取暂停。若提示“请用搜索”，可以先回首页收起该分类的原版分组。缺少名称和分组信息时，校准无法区分总格数相同的不同排列，可通过上述变量覆盖，设为 `-1` 可停用校准。

如果本包成员连续占据某个原版分类的末尾，并且发布时已确定前面有多少格，可以在 `rimeweave.json` 中用 `bedrockCreativePrefix` 固定该分类。例如前面有 162 格时，设置 `"bedrockCreativePrefix": { "items": 162 }`。编译器会把原版格号直接写进按钮，省去该分类的名称和分组探测。运行时只核对总格数是否等于前缀格数加本包成员数。这个检查无法识别总数相同的重排，混装包建议保留自动定位。未指定的分类仍自动定位。

## 各端如何显示

| 平台 | 分页和组 |
| --- | --- |
| Fabric / NeoForge | 注册独立原生分页。组按顺序连续排列，原版组映射到对应的 Java 标签页，没有基岩的折叠按钮 |
| 国际基岩 | 经典界面通过 JSON UI 翻页，原版分类提供物品数据。自定义组和排序需要 1.21.60 以上，项目可选 1.21.120 或 1.26.32。框架默认 1.21.50 支持简单分类 |
| 网易 | 生成原生分页和分组。自定义组不足两项时直接放在所属分页。组员顺序由列表指定，散项与分组间的相对位置由引擎决定 |

参考[微软物品目录说明](https://learn.microsoft.com/en-us/minecraft/creator/documents/craftingitemcatalogdocumentation)、[网易分组](https://github.com/MCNeteaseDevs/netease-bedrock-wiki/blob/main/mcguide/20-玩法开发/15-自定义游戏内容/12-自定义物品分组.md)和[网易分页](https://github.com/MCNeteaseDevs/netease-bedrock-wiki/blob/main/mcguide/20-玩法开发/15-自定义游戏内容/13-自定义物品分页.md)。
