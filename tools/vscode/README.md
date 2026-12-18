# Rimeweave 霜织

打开包含 `rimeweave.json` 的可信工作区，点击活动栏的 Rimeweave 图标，在左侧选择项目和 VS Code 启动配置。新建项目的基岩版游戏调试会构建包并启动项目独立开发服务器，再由 Mojang Minecraft Bedrock Debugger 附加。首次使用时选择官方 Bedrock Dedicated Server 可执行文件。

新建项目也包含 Fabric 和 NeoForge 调试配置：启动时选择游戏目录、1.21.1 配置，Fabric 还需指定 Fabric API。结束调试后请自行关闭客户端以保存世界。Fabric 已验证真实游戏中的 V8 协议断点，VS Code 的 TypeScript 断点尚未验证；NeoForge 和基岩调试尚未在真实游戏或服务器验证，网易调试尚未接入。Node 预览和性能数据为模拟，不代表游戏运行性能。
