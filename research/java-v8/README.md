# Java V8 Inspector 调试验证

调试构建通过 `lib/targets/java-v8-runtime.mts` 把 Javet V8 宿主打入 Java 模组，`lib/v8-debug.mts` 在本机回环地址提供 CDP WebSocket 桥。常规 Java 构建仍使用 QuickJS。`lib/java-dev.mts` 连接打包、隔离游戏目录和调试桥；`java-dev` 与 VS Code 启动配置使用这一入口。调试器断开后会恢复 V8 的等待状态，停止调试只关闭桥，不强制结束正在运行的游戏；游戏结束前会保留目录占用锁。

在 Windows x64 上，已用安装好的 Fabric Loader、Fabric API 和 Minecraft **1.21.1** 启动隔离目录中的独立游戏及新建世界。通过 CDP 在游戏内 V8 脚本的生成 JavaScript 行设置断点，验证了暂停、断点 ID、恢复和后续游戏 tick。没有读取启动器账户凭据，也没有使用原有世界。`project-debug-smoke.mts` 是本机实验脚本，包含仅适用于该机器的安装路径；执行它会启动游戏，完成后须在游戏内正常退出。

下面的验证与上述真实游戏测试有不同范围：

- `InspectorSmoke.java` 和 `cdp-smoke.mts` 验证独立 JVM 的 V8 Inspector 协议。
- `jar-debug-smoke.mts` 验证 Fabric 和 NeoForge 调试 JAR 在模拟宿主中的加载和断点；这不能证明 NeoForge 游戏内调试可用。
- `project-debug-smoke.mts` 验证真实 Fabric 游戏中的 JavaScript CDP 断点，但不证明 VS Code 断点或 TypeScript 源码映射。
- `vscode-attach-host.mts` 为 VS Code 连接实验启动游戏；截至目前，VS Code attach 和 `.mts` 源码断点尚未实测通过。一次游戏在尝试连接前异常退出，退出码为 `0xC0000409`，原因尚未确定。

同一隔离世界也验证了 V8 调试构建注册自定义实体，并由 TypeScript 调用 `world.spawnEntity` 创建实体。真实 NeoForge 启动、其他操作系统的 V8 原生包和真实 VS Code 断点仍需验证。当前游戏启动器要求完整解析、资源及原生库齐全的本地 1.21.1 profile；它不从用户启动器获取登录信息，也不能作为通用在线账户启动器。
