# DecCoffee · 林间咖啡馆

## 直接体验

日景默认为晴天。点击「露台」能看到门前的木桥和临溪座位，从店里出门可以直接走到桌边。点击「林间」可仰看蓝天和穿过树冠的光束，右上角可切换暮色。两种渲染模式共用瑞利单次散射天空和太阳方向，晴天时按树冠和建筑的遮挡实时计算体积光。

- 双击 `DecCoffee.html`，用支持 WebGL 2 的浏览器离线查看新馆。拖动旋转，右键平移，滚轮缩放，点击查看方块。按 WASD 直接从室内过道开始漫游，拖动转向，Shift 疾跑，空格跳跃。右上角可切换暮色和光追。开启光追后，行走、拖动和缩放时都会逐帧追踪光线，停下后继续采样降噪。另有 `deccoffee-1.0.0-wiki.html` 可查看框架生成的 Wiki。
- 基岩版打开 `DecCoffee-Forest.mcworld` 导入。地图已内置行为包和资源包。单独的 `.mcaddon` 供其他世界使用。
- Java 版使用 **1.21.1**。选择 Fabric、NeoForge 或 Forge，将对应的一个 JAR 放入该实例的 `mods`，Fabric 还需 Fabric API。把 `DecCoffee-Java-1.21.1-world.zip` 里的 `DecCoffee-Forest` 文件夹解压到 `saves` 后再进游戏。自定义方块需要模组注册，请保留模组。此前的 1.19.3 转换存档可以继续单独保留。
- 两份整合地图都是原地图的副本。新馆位于原建筑东侧，入口约为 `218 -59 0`。网页展示新馆和周围林地。
- 网易和 LeviLamina 分别使用同名 ZIP。LeviLamina 需要 LSE Node 环境，并为世界启用包内的附加包。

## 在其他世界放置

安装对应插件后，进入已加载且空旷的区域，预留建筑和周围林地的空间。放置会替换原有方块，请先备份。四组函数均使用执行位置作为原点，执行时保持位置不变，或用 execute positioned 指定相同的坐标。整合地图已经放置好，无需重复执行。

| 分组 | Java | 基岩 |
| --- | --- | --- |
| 地面 | `/function deccoffee:place/land` | `/function deccoffee/place/land` |
| 建筑 | `/function deccoffee:place/cafe` | `/function deccoffee/place/cafe` |
| 西林 | `/function deccoffee:place/forest_west` | `/function deccoffee/place/forest_west` |
| 东林 | `/function deccoffee:place/forest_east` | `/function deccoffee/place/forest_east` |

## 从 Rimeweave 仓库构建

在仓库根目录使用 Node.js 24、Python 3 和框架所需的 Java 构建环境。构建脚本读取本地基岩版 vanilla 资源包和同级版本补丁。若未自动识别，请将环境变量 `RIMEWEAVE_BEDROCK_PACK` 指向包含 `textures/blocks` 的 vanilla 目录。

```sh
npm ci
npm ci --prefix examples/deccoffee/tools
node examples/deccoffee/build.mjs
```

只生成网页可运行 `node examples/deccoffee/build.mjs web`。产物位于 `examples/deccoffee/dist`。两个整合存档另由原始世界副本写入生成，不属于插件构建输出。

- 源场景保存在 `scene.json.gz`。更新场景时可在示例目录执行 `blender --background --factory-startup --disable-autoexec DecCoffee.blend --python tools/extract.py`，将文件名替换成实际路径。
- `tools/blocks.py` 生成共用的方块定义、几何与地图快照。中间文件位于 `.rimeweave/project`，无须把单个模型加入源码库。Java 端读取 JAR 内的 `rimeweave/deccoffee/blocks.json` 注册静态模型方块。
- `tools/materials.py` 定义材质对应关系，`tools/textures.mjs` 将 39 种原版贴图打入 17 张游戏图集和一张网页图集。来源记录在 `.rimeweave/project/web/sources.json`。树叶应用固定着色，水面采用静态帧。
- 场景按方块网格重建。树冠、曲面和碰撞形状有所简化，溪水为装饰方块。网页使用 WebGL 2 混合渲染。光栅化确定可见表面，体素射线追踪计算阴影、一次漫反射和粗糙反射。移动时根据帧耗时调整光线采样分辨率，保留原始画面分辨率的几何边缘和材质。
