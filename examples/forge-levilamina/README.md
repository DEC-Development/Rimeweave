# Forge 和 LeviLamina

[runtime 模式](rimeweave.json) · 配置目标 `forge`、`levilamina` · [示例总览](../README.md)

同一份[主脚本](src/main.mts) 实现服务器启动计数、玩家进服计数、钻石块保护以及服务器定时消息。计数写入服务器的持久化数据。启动计数用于观察重启或热重载后脚本是否再次执行。

首先在仓库根目录运行 `npm ci`。以下两条命令分别用于构建和持续监听。

```sh
node lib/cli.mts build --project examples/forge-levilamina
node lib/cli.mts watch levilamina --project examples/forge-levilamina
```

- Forge 使用 Minecraft Java 1.21.1、Forge 52.1.22、JDK 21。将 `dist/*-forge-aot-*.jar` 放入游戏的 `mods/` 目录。
- 本示例显式配置 `levilaminaRuntime: "node"`。LeviLamina 使用 Bedrock Dedicated Server 1.21.120、LeviLamina 1.7.x 与 LegacyScriptEngine Node.js。通过 `lip install LegacyScriptEngine#nodejs@0.16.1` 安装兼容的脚本引擎。解压 `dist/*-levilamina.zip`，复制其中 `plugins/server_demo` 至服务器的 `plugins/` 目录。将 `server_demo.mcaddon` 中的包安装并在测试世界启用。修改逻辑后可以在服务器执行 `ll reload server_demo`，修改资源包需要重新加载世界。

Forge 的 VS Code 启动配置通过现有 Java JDWP 调试链路生成，选择已安装的 Forge 1.21.1 游戏配置即可。LeviLamina 的 Minecraft Script API 调试使用 `levilaminaRuntime: "script-api"`，可在原有 runtime 示例中使用。

## 进服验证

连接两次，查看 `Visit #` 后的数字是否递增。用 `/give @s minecraft:diamond_block` 取得钻石块，放下后尝试破坏。保持在线 1200 刻，观察在线人数提示。服务器启动次数保存在 `world.data` 的 `starts` 字段中。
