# 编译后端、游戏版本与 SDK 边界

同一个 SDK 声明，在不同游戏版本上可能需要不同的注册方式、事件接口、数据格式与依赖。兼容性的单位是“平台 + 游戏版本 + 原生实现”，不能只修改 manifest 的版本范围。Fabric 和 NeoForge 即使面向相同的 Minecraft 版本，也各自拥有后端。

## 指定输出版本

项目的 `minecraft` 字段按平台选择版本，模组自身的 `version` 保持独立：

```json
{
  "targets": ["fabric", "neoforge", "bedrock"],
  "minecraft": {
    "fabric": ">=1.21.1 <1.22",
    "neoforge": "1.21.1",
    "bedrock": "1.21.x"
  }
}
```

也可以在构建或热编译时覆盖所选平台的范围：

```sh
rimeweave build fabric --minecraft ">=1.21.1 <1.22"
rimeweave watch bedrock --minecraft "1.21.50"
```

支持精确版本（`1.21.1`、`1.22`）、通配符（`1.21.x`、`1.x`、`*`），以及用空格连接的比较条件（`>=`、`>`、`<=`、`<`、`=`）。比较按数字进行，`1.22` 与 `1.22.0` 相等。不支持快照名、预览版、`^`、`~` 或 `||`。

范围从已注册后端明确列出的版本中筛选，按版本升序逐个编译，不会下载所有 Minecraft 版本，也不会推定范围内每个版本都兼容。所选的任何平台没有匹配版本，整个构建立即报错，列出该平台可选版本；版本选择发生在设计生成和原生编译之前。

显式指定范围时，每个游戏版本都有独立产物，例如 `winter-0.1.0-mc1.21.1-fabric.jar`。运行时项目使用 `-aot-系统-架构.jar` 后缀，构建需要 JDK 21 和支持 C++20 的 clang++。没有指定范围的平台保留默认版本和原文件名，避免旧项目无意升级。构建等待所有任务成功后才写入产物，因此后续编译失败不会覆盖上次成功的文件。`dist/` 中过去构建的其他产物会保留。

内置版本如下；新增版本需要提供真正实现相应 API 的后端。

| 平台 | 内置 Minecraft 版本 | 原生实现 |
| --- | --- | --- |
| Fabric | 1.21.1 | JDK 21、Loom 1.10.5、Fabric API 0.116.12+1.21.1 |
| NeoForge | 1.21.1 | JDK 21、ModDev 1.0.11、NeoForge 21.1.172 |
| Forge | 1.21.1 | JDK 21、ForgeGradle 7.0.42、Forge 52.1.22、LLVM AOT |
| Bedrock | 1.21.50（默认）、1.21.120、1.26.32、1.26.50、1.26.70、1.26.71 | 按目标版本和使用的功能选择 [Script API 依赖](#基岩版依赖) |
| 网易 | 1.19.50 | 原有规则后端，尚无 TS 运行时 |
| LeviLamina | 1.21.120 | LeviLamina 1.7.5、LegacyScriptEngine Node.js 0.16.1、基岩资源包格式 |

Forge 使用其官方映射与注册接口编译 Java 类。公共 Java 内容生成器复用 Minecraft 的类型，加载器事件及客户端扩展按目标适配。模组内的 Java 宿主类与原生库作为资源隔离加载，避免 Forge 的模块扫描误识别脚本引擎私有类。Forge 的 HUD 和玩家动画使用原生客户端网络通道，并由加载器的客户端入口注册。

LeviLamina 产物包含 `plugins/<id>/` 和配套 `.mcaddon`。runtime 项目默认由基岩原生 Script API 执行 TypeScript 编译后的脚本，实体控制器、动画、状态效果、附魔和粒子变量沿用基岩后端的实现与版本约束。需要直接调用 LSE Node.js 宿主的项目可设置 `"levilaminaRuntime": "node"`，该模式目前支持基础世界、实体、玩家访问、同步取消事件、持久化及无变量粒子。rules 项目由 LSE 游戏 tick 调度规则。

`java-dev` 支持已安装的 Fabric、NeoForge 和 Forge 1.21.1 客户端，使用 JDWP 调试。`levilamina-dev` 启动隔离的 LeviLamina 开发服务器，使用 Minecraft Bedrock Debugger 连接 Script API。两者均在启动前进行正常构建。

## 基岩版依赖

下表列出内置后端可构建的国际基岩版版本和生成的行为包清单依赖。省略 `minecraft.bedrock` 时使用 1.21.50。指定 `1.21.x` 会分别构建 1.21.50 和 1.21.120。各版本的实机验证进度见 [平台与版本](../README.md#平台与版本)。

| 游戏版本 | `@minecraft/server` | 功能差异 |
| --- | --- | --- |
| 1.21.50 | 1.16.0 | 不支持按玩家渲染 |
| 1.21.120 | 1.16.0，按玩家渲染时为 1.18.0 | 支持按玩家渲染 |
| 1.26.32 | 1.16.0，按玩家渲染时为 1.18.0，启用动态表单或世界生成时为 2.8.0 | 通过脚本注册自定义维度 |
| 1.26.50 | 2.10.0 | 支持原生方块实体和维度文件 |
| 1.26.70、1.26.71 | 2.12.0 | 方块使用 `base_time_to_destroy` 和 `min`、`max` 碰撞箱数组。动态流式表单使用 `@minecraft/server-ui` 2.4.0 |

版本由[基岩版后端](../lib/platforms/bedrock/version.mts)声明。[26.71 热修复](https://feedback.minecraft.net/hc/en-us/articles/51139845580557)沿用 [26.70 的方块格式和脚本接口](https://feedback.minecraft.net/hc/en-us/articles/50315932701837)。用 `rimeweave build bedrock --minecraft 1.26.71` 构建时，行为包和资源包的 `min_engine_version` 均为 `[1, 26, 71]`，方块文件的 `format_version` 为 `1.26.70`。

基岩版的 `minecraft:digger.destroy_speeds` 要求整数。编译器把工具及其指定方块的挖掘速度四舍五入到整数，保留 `minecraft:mining_speed` 声明的原始值。按状态设置 `tickRanges` 时，只有启用 `minecraft:tick` 的状态会绑定定时回调。

## 可替换后端

编译扩展使用独立的构建时入口 `@dec-development/rimeweave/compiler`，不会把编译工具加入游戏脚本。项目通过 `compilerModules` 加载模块，路径相对项目，以 `./` 开头，也可以填写已安装的包名：

```json
{
  "compilerModules": ["./compilers/bedrock.mts"]
}
```

模块 default 导出 `CompilerBackend[]`。下面的例子复用原生生成器，在生成包内增加构建信息；完整可运行项目见 [compiler-backend](./compiler-backend)。

```ts
import { builtinBackends, type CompilerBackend } from "@dec-development/rimeweave/compiler";

const base = builtinBackends.find(backend => backend.id === "bedrock-1.21.50")!;

export default [{
  ...base,
  id: "project-bedrock",
  replaces: [base.id],
  async compile(context) {
    const artifact = await base.compile(context);
    artifact.files[context.config.id + "_BP/build-info.json"] =
      JSON.stringify({ minecraft: context.minecraft });
    return artifact;
  },
}] satisfies CompilerBackend[];
```

独立实现后端时声明 `apiVersion: 1`、唯一 `id`、`target`、明确支持的 `versions`、其中一个 `defaultVersion`，以及 `compile(context)`。只有在原生 API、依赖和资源格式确实兼容时才共用实现；发生断裂时提供另一个后端。新增版本无需修改构建调度器或玩法 SDK。Java 1.21.1 的现有依赖、JDK 与 pack 格式集中在 `lib/platforms/java/versions/1.21.1.mts`，属于这个原生实现，不是任意版本的通用模板。

`context` 包含当前 `target`、精确的 `minecraft`、仅包含当前平台的 `config`、共享前端收集的 `declarations`、规则模式的 `rules`，以及按后端 ID 和版本隔离的 `cacheDirectory`。后端需要使用缓存时自行创建该目录，并把源码、工具链与生成参数纳入自己的缓存键。声明和规则是只读输入，不能修改；需要转换时创建自己的数据。平台相关的可用性检查、代码生成、资源处理与依赖打包由后端负责，最后返回 `{ files, extension, classifier? }`，其中 `extension` 为 `jar`、`mcaddon` 或 `zip`。

内置后端先注册，再按模块顺序注册项目后端。覆盖已有实现必须在 `replaces` 中明确列出其 ID；同一平台和游戏版本出现多个实现、重复 ID、不存在的替换目标或接口版本不匹配均报错，避免由加载顺序悄悄决定产物。不同版本的后端可并存；同一目标没有版本选择时使用第一个已注册后端的默认版本，正式项目建议显式指定 `minecraft`。

Node 构建工具也可直接调用：

```ts
import { build } from "@dec-development/rimeweave/compiler";

await build(projectRoot, "fabric", true, {
  minecraft: ">=1.21.1 <1.22",
  backends: projectBackends,
});
```

模块是本机执行的构建代码，只有配置了它的项目才加载。热编译监视项目 `compilers/` 和显式配置的本地入口，入口文件修改后重新加载；扩展的间接依赖修改需要重启 watch。

## SDK 的演进方向

玩法层维持类型化 TypeScript，表达实体、粒子、事件、容器和状态等游戏意图。版本与加载器依赖不进入 `entity`、事件回调或普通游戏脚本参数，避免一份玩法源码随目标组合不断分叉。确实有差异的事件阶段、取消能力和参数语义必须如实建模，由目标后端拒绝无法实现的能力，不能静默省略。

前端负责解析 TypeScript、收集声明与产生目标无关的表示。例如粒子回调先变成表达式树，Java 与 Bedrock 再各自降级；规则模式同样保留独立的规则表示。当前后端接口沿用现有声明结构，没有再创建一套重复的玩法模型。`apiVersion` 约束编译扩展协议；将来声明或规则表示发生不兼容变更时，应显式升级这个协议，而不是让旧后端猜测字段含义。

版本后端拥有原生 API 语义、依赖坐标、注册与事件绑定、资源格式及字节码生成。可复用的原生代码生成器仍放在现有 `platforms/java` 等目录；后端按实际兼容范围组合它们。依赖版本相近并不代表源码或二进制兼容，不能把所有差异收敛成一张版本号替换表。

构建调度层只展开版本任务、调用后端和发布结果。它不再根据玩法内容决定如何注册 Fabric 实体或生成 Bedrock UI。后端对自己的支持声明负责，需要通过原生编译和游戏验证来扩大 `versions`；版本范围选择器本身不构成游戏兼容性证明。
