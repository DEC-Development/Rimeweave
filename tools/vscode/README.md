# Rimeweave 霜织

创建项目时可以选择 Markdown。打开 `entry` 为 `design` 的项目后，在侧边栏的“Markdown 玩法”中选择自动检测、Codex CLI 或 Claude Code。内置 Markdown 语言服务器提供补全、章节导航和悬停帮助，编辑时本地检查标题和空章节，点击“检查项目”按需调用 Agent。冲突在原句下标红，详情见“问题”面板。更换 Agent 后可用“重新生成脚本”跳过缓存。

打开包含 `rimeweave.json` 的可信工作区，点击活动栏的 Rimeweave 图标，在左侧选择项目和 VS Code 启动配置。新建项目的基岩版游戏调试会构建包并启动项目独立开发服务器，再由 Mojang Minecraft Bedrock Debugger 附加。首次使用时选择官方 Bedrock Dedicated Server 可执行文件。

新建项目也包含 Fabric 和 NeoForge 调试配置：启动时选择游戏目录、1.21.1 配置，Fabric 还需指定 Fabric API。结束调试后请自行关闭客户端以保存世界。Java 目标使用 JDWP，需要 Debugger for Java，暂不支持 TypeScript 断点。NeoForge 和基岩调试尚未在真实游戏或服务器验证，网易调试尚未接入。Node 预览和性能数据为模拟，不代表游戏运行性能。
