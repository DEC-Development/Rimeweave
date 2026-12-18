# 架构与目录职责

公共 SDK 位于 `sdk/`，构建与开发工具位于 `lib/`，游戏内宿主位于 `runtime/`，VS Code 集成位于 `tools/vscode/`。实体定义是原生资源和运行时代码绑定的共同来源。

```text
lib/
  cli.mts                  参数解析与流程调用
  project/                 配置、类型检查、公共路径、脚手架
  compiler/
    rules/                 规则加载与命令中间表示
    entities/              实体加载、校验和运行时绑定入口
  build/                   产物类型、构建编排、资源合并
  platforms/
    java/                  Java 包、脚本、QuickJS/V8、共享实体源码
    fabric/                Fabric 注册、映射和渲染器生成
    neoforge/              NeoForge 注册和渲染器生成
    bedrock/               行为包、SAPI 适配和实体 JSON
    netease/               网易包与 Python 入口
  dev/
    java/                  隔离客户端、调试会话和退出控制
    bedrock/               隔离服务器、调试会话和退出控制
    inspector/             V8 调试协议传输
    preview/               离线预览
    benchmark/             JVM 引擎基准
```

`project/` 不依赖编译器或平台。`compiler/` 只使用公共配置和 SDK 声明。平台适配使用编译结果，但不调用构建编排或启动游戏；它只从 `build/artifacts.mts` 导入产物类型。`build/` 组合编译器和平台实现，`dev/` 在这些能力之上管理进程与调试。

Fabric 和 NeoForge 复用 Java 宿主及实体源码。游戏脚本引擎由框架统一管理，构建与调试均使用 V8，QuickJS 保留用于引擎基准对比。网易复用基岩数据格式并添加 Python 入口。SDK 安装路径统一由 `project/paths.mts` 解析，不在不同文件中按目录深度推算。

## 实体定义与代码

`src/entities.mts` 包含基础属性、原生 AI、状态、命名事件、触发源以及可选 TS 回调。构建阶段只校验声明数据，不执行游戏回调。同一模块会进入游戏脚本并自动绑定回调。

简单事件直接使用 `events.<名称>.run(entity)`；需要实例私有数据时再提供 `controller(entity)`。状态的 `onEnter`、`onExit`、`onTick` 与原生行为写在同一状态中，避免维护第二份状态表。

基岩通过实体属性、组件组和原生计时器实现状态，生成的脚本事件桥负责回调。Java 两种加载器共用 AI Goal、同步实体数据、NBT 存档和按服务器分配的事件队列。调用事件和观察到状态变化不保证处于同一 tick。

实体加载时附着绑定，卸载时释放。闭包属于当前加载周期，原生状态保存在游戏数据中；卸载不等同于死亡。首次附着运行 `controller.onAttach`，不重放当前状态的 `onEnter`，避免重新加载区块时重复执行进入状态的动作。未绑定的实体不积累脚本事件。

`examples/` 放可构建示例。依赖、生成物和测试世界进入被忽略的 `node_modules/`、`dist/`、`.rimeweave/`。本地实验位于被忽略的 `research/`，正式构建不依赖它。
