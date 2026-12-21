# 世界生成

把维度定义放在入口或由入口静态导入的 `.mts` 模块。框架收集顶层声明，同一份定义可用于规则模式和运行时模式。网易目前只接收规则模式。完整项目见[冬境](../examples/worldgen/README.md)。

```ts
import {
  defineDimension, terrain, biome, landmark, template, box, grove, ore, scatter, portal,
} from "@dec-development/rimeweave/worldgen";

const crystal = template("crystal",
  box("minecraft:blue_ice", [-1, 0, -1], [1, 2, 1]),
  box("minecraft:packed_ice", [0, 3, 0], [0, 5, 0]),
);
const wall = template("wall", box("minecraft:stone", [-10, 0, 0], [10, 4, 0]));

export const realm = defineDimension("north",
  terrain({ sea: 57, warp: 16, caves: 0.05 }),
  biome("ridge", "minecraft:snow", { elevation: 1, cliff: "minecraft:stone" }),
  biome("valley", "minecraft:moss_block", { moisture: 0.4, beach: "minecraft:gravel" }),
  landmark("remnants", { spacing: 128, blend: 10 }, wall),
  grove("ice", { biomes: ["ridge"], attempts: 4 }, crystal),
  ore("minecraft:iron_ore", { minY: 6, maxY: 48, size: 8 }),
  scatter("minecraft:gravel", { biomes: ["valley"], attempts: 1, size: 3 }),
  portal("minecraft:obsidian", "minecraft:amethyst_shard", 60),
);
```

## 地形和群系

`terrain` 的 `scale` 控制噪声尺度，`relief` 控制起伏，`warp` 控制坐标扭曲距离。地形以 Y=0 为底，海平面 `sea` 取 10 到 140。海陆、侵蚀、山脊、河谷和局部起伏共同决定高度。洞穴在高度分层的噪声间插值，`caves` 在 0 到 0.4 之间，值越大越空，0 关闭洞穴。

每个位置按温度、湿度和相对海拔到群系中心的距离选择最近的群系。相对海拔为 `(地表高度 - sea - 8) / 32`，高处更冷。地表材料、两层土壤、陡坡、岸线、水面结冰和植物由这个逻辑群系决定。引擎自己的天气、天空、刷怪和群系查询仍使用平台原生群系。基岩 1.26.50 起与 Java 使用一个默认原生群系，较早的基岩版沿用空维度默认值。

## 结构与地物

用 `...stamp(屋舍, [12, 0, -12], 2)` 把子模板旋转两个直角后平移到村庄坐标内。旋转次数为 0 到 3，整个村庄仍会统一切片。相同类型的生成规则可以复用同名且几何完全一致的模板。

首条 `landmark` 可以启用 `startingSite: true`。正坐标原点区域会固定使用第一个模板，预留入口和过渡带，在水上抬高地基，不受随机概率、坡度和群系限制。其余区域仍使用常规选址。

国际基岩版可为地标设置 `residents: [{ typeId: "minecraft:villager", at: [-4, 1, 4] }]`，每处最多 16 个。相对坐标跟随模板旋转，水平偏移限制在 ±7 格。玩家靠近且中心及相邻八个区块生成完成并已加载时，每十刻尝试生成一名居民。每个位置按列表索引记录一次生成状态，保持已发布列表的顺序。居民使用原生 AI，建筑布局不会自动注册原版村庄或保证村民认领工作站。Java 和网易目前仅生成聚落结构。

- `template` 的原点在底面中心，`box` 的两个端点都包含在内。后面的方体覆盖前面的方体。显式空气用于挖空，未声明部分保持原状。使用各端都存在的普通方块 ID，不支持任意实体、箱子 NBT 或定向方块状态。示例里 `minecraft:snow` 在 Java 映射为完整雪块。
- `landmark` 每个区域最多选一个候选点，`spacing` 是 16 的倍数。边距至少容纳最大变体半径及 `blend` 过渡带，两侧预留后还要有一个中心区块。按中心群系、概率和地基九点高差 `maxSlope` 筛选，再从变体中等概率选取，按 90° 旋转。较早声明的结构优先。塔基和外沿按世界坐标计算，跨区块时不依赖邻区块的加载顺序。
- `grove` 在噪声控制的密度场内成片放置小模板。模板半径不超过 7 格，落点避开地标和入口，且不跨区块。不同林带可以引用同一棵树的模板。
- `ore` 在地下沿随机路径生成矿脉，跳过洞穴。`scatter` 沿地表生成斑块。两者的 `attempts` 是每区块尝试次数，`size` 是每次最大步数，走出区块时结束。更靠后的规则可能覆盖前面的材料。
- 结构由 TS 方体声明编译。基岩和网易在构建期间烘焙四种朝向的 `.mcstructure`，大结构按所属区块切片，缓存保存在项目的 `.rimeweave/structures`。不需要在游戏中逐块搭建。已有的任意 `.mcstructure` 文件没有自动转换为跨端模板。

## 加载、传送与存档

框架使用项目 ID 作为维度命名空间。运行时可调用 `world.getDimension("winter_realms:winter")`。在主世界搭完整的 4×5 门框，主手持钥匙站进门内。每名玩家保存最后使用的入口。同一项目内不同目的地应有不同的门框和钥匙组合。入口只通往主世界和指定维度，不支持任意两扇门之间的路由。

国际基岩版可用 `portal("minecraft:obsidian", "minecraft:amethyst_shard", { command: "rw:go", cooldown: 60 })` 显式开启往返指令。所有玩家可输入 `/rw:go` 传送自己，命令不要求开启作弊，也不要求持有钥匙。指令名在同一项目中必须唯一。未配置时只使用门框。

国际基岩 1.26.32 通过启动事件注册空维度，1.26.50 和 1.26.70 生成维度 JSON。脚本在玩家周围扫描已加载区块，按距离调度，同一区块共享进度。传送时先建立临时加载区，额度允许时生成中心 3×3 区块，否则只生成落点区块。落脚面和两格净空通过检查后再传送，最后释放临时加载区。

`radius` 按区块计，取 1 到 12。`writesPerTick` 是每个维度每刻的批量操作预算，取 1 到 128，一次最多传 1024 个散点。基岩版会合并相邻且基底高度差不超过一格的岩层，每次合并填充最多 4096 格，剩余高差与地表一起按材料批量写入。预算限制调用次数，实际耗时还受光照、流体、方块更新和设备影响。高空高速移动可能超过生成速度。已完成区块按 32×32 区域记录，未完成区块保存游标。修改地形规则后检测到旧的未完成任务会拒绝续写。保留同一行为包 UUID 和维度 ID，避免丢失生成记录。

Fabric 与 NeoForge 1.21.1 通过原生 ChunkGenerator 生成地形，使用游戏随机源。网易使用独立数字维度、平坦底图、Python 调度和方块调色板。可以用 `neteaseId` 指定不冲突的维度号。各端默认种子派生、方块状态和物理更新可能有差异。希望复现同一份噪声场时显式传入相同的文本种子。

### 国际基岩版区块恢复

每个维度每刻最多批量填充 4096 格，结构切片独占一刻，单个切片的实际体积取决于模板。写入结束后先回读，再记录完成状态。回读只能确认内存里的方块，无法保证客户端已保存到磁盘。

重进后，生成器会检查玩家附近及传送目的地的已加载区块。若旧进度仍在，且间隔至少三刻的两次全高检查均为空，就清理该区块的旧进度，按当前种子和规则重新生成。检查结果约五秒后过期。已完成区块只要还留有非空气方块就不会自动重铺，部分缺失的建筑和玩家物品需从备份恢复。人为清空整个区块也会触发重建。

## 预览

`rimeweave world-preview north --seed winter-01` 在项目的 dist 下生成 HTML 和 JSON。预览覆盖原点附近 512×512 格，统计完整的基岩写入计划。统计数据不含游戏引擎执行时间，不能替代实机帧率测试。
