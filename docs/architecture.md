# 架构与目录职责

公共 SDK 位于 `sdk/`，构建与开发工具位于 `lib/`，游戏内宿主位于 `runtime/`，VS Code 集成位于 `tools/vscode/`。实体定义是原生资源和运行时代码绑定的共同来源。

```text
lib/
  cli.mts                  参数解析与流程调用
  project/                 配置、类型检查、公共路径、脚手架
  compiler/
    prepare.mts            解析资源引用，校验实体、物品、界面和规则之间的关系
    rules/                 规则加载与命令中间表示
    entities/              实体加载、校验和运行时绑定入口
  build/                   后端注册、版本调度、资源合并和产物发布
  platforms/
    placement.mts          将允许放置的地图转换成各平台的函数文件
    java/                  Java 三种加载器的编译流程、脚本、QuickJS/V8、共享实体源码
    fabric/                Fabric 注册、映射和渲染器生成
    neoforge/              NeoForge 注册和渲染器生成
    bedrock/               基岩包编译、Script API 适配、实体 JSON 和属性编码
    netease/               网易包与 Python 入口
    levilamina/            插件入口和配套基岩包
  dev/
    java/                  隔离客户端、调试会话和退出控制
    bedrock/               隔离服务器、调试会话和退出控制
    inspector/             V8 调试协议传输
    preview/               规则、运行时和世界生成的离线预览
    benchmark/             JVM 引擎基准
```

`project/` 不依赖编译器或平台。`compiler/` 只使用公共配置和 SDK 声明。平台适配使用编译结果，但不调用构建编排或启动游戏；它只从 `build/artifacts.mts` 导入产物类型。`build/` 组合编译器和平台实现，`dev/` 在这些能力之上管理进程与调试。

Fabric 和 NeoForge 复用 Java 宿主及实体源码。游戏脚本引擎由框架统一管理，构建与调试均使用 V8，QuickJS 保留用于引擎基准对比。网易复用基岩数据格式并添加 Python 入口。SDK 安装路径统一由 `project/paths.mts` 解析，不在不同文件中按目录深度推算。

## 实体定义与代码

实体通过 `actions` 组织 AI、动画和时间轴，`on` 处理触发和选择。编译器生成平台需要的原生状态和计时器。

方块和物品在定义上声明脚本。静态分析只读取字段默认值、回调签名和 `render` 的有限返回值。运行时把事件还原为对应的实例和玩家，字段访问由宿主读写。方块按维度和位置保存，物品用手持实例标识核对写入目标。

基岩通过实体属性、组件组和原生计时器实现状态，生成的脚本事件桥负责回调。Java 两种加载器共用 AI Goal、同步实体数据、NBT 存档和按服务器分配的事件队列。调用事件和观察到状态变化不保证处于同一 tick。

实体加载时附着绑定，卸载时释放。重新加载区块不会重放当前动作的 `onEnter`。跨加载保存的内容写入实体数据。

`examples/` 放可构建示例。依赖、生成物和测试世界进入被忽略的 `node_modules/`、`dist/`、`.rimeweave/`。本地实验位于被忽略的 `research/`，正式构建不依赖它。
