# 在 DSH 和 Operit 对话里开发 Mod

用当前会话的模型读设计、找冲突和生成 TypeScript。插件调用项目安装的 Rimeweave CLI 完成类型检查、记录记忆与打包。只在信任的本地项目中启用，宿主终端需要 Node.js 22.18+，Java 目标还需要 JDK 21 和 Gradle 构建环境。

## 构建与安装

在框架根目录执行以下命令。示例项目路径可以换成你自己的目录。

```sh
npm ci
npm run plugins
node lib/cli.mts create ../SnowPost --design
cd ../SnowPost
npm install
```

| 宿主 | 从框架根目录安装 | 启用后 |
| --- | --- | --- |
| [DeepSeek Harness](../tools/dsh) | `dsh plugin add ./dist/dsh-rimeweave-0.1.0.tgz` | 重新启动对应 profile，确认工具列表包含 `rimeweave`。 |
| [Operit](../tools/operit) | 在插件管理中导入 `dist/rimeweave.toolpkg` | 在当前空间启用“霜织 · Minecraft 玩法编译”，允许项目文件读写和本地终端。 |
| [VS Code](../tools/vscode) | `npm run extension`，从 VSIX 安装 `dist/rimeweave.vsix` | 编辑时使用内置语言服务器。检查和构建可选 Codex CLI 或 Claude Code。 |

DSH 遵循[官方工具接口](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/tool.zh.md)和[组合包格式](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.zh.md)。Operit 需要支持 ToolPkg API 2.0.1 的宿主，工具的文件系统和隐藏终端必须能访问同一个本地绝对路径。两个对话插件均要求在项目中安装这一版 SDK。

## 在对话中试一次

> 用 rimeweave 检查 D:/Mods/SnowPost 的玩法。请读取完整请求，发现矛盾就告诉我哪两句冲突。否则用当前会话增量编译，检查通过后打包 bedrock。保留现有的 Markdown。

`rimeweave` 工具接受 `project` 绝对路径和下列 `action`。对话工具设置了 `RIMEWEAVE_CACHE_ONLY=1`，不会再启动 Codex CLI 或 Claude Code。

| 操作 | 作用 |
| --- | --- |
| `request` | 返回 `revision`、复用条数和提示词。按 `pages` 逐页获取，后续请求附同一 `revision` 和页码 `page`，按顺序连接 `prompt`。空提示词表示可以直接检查。 |
| `apply` | 提交同一 `revision` 和 JSON 字符串 `reply`。只返回提示词要求的代码块或原文诊断。设计已改变时重新读取任务。 |
| `check` | 校验当前设计和生成脚本。缺少有效缓存时提示先编译。 |
| `build` | 构建项目。可选 `target` 为 `bedrock`、`fabric` 或 `neoforge`，省略则按项目配置构建。 |

两个插件都从项目 CLI 的 `design-request --incremental` 获取[编译指引](../skills/rimeweave-design/SKILL.md)。生成[物品、方块与实体](game-objects.md)时，分别用 `item(id, options)`、`block(id, options)`、`entity(id, options)`，显示名写在 `options.name`。生成前核对目标平台的事件支持表。

- 用 `base` 复用模板。物品和方块的 `traits` 是事件钩子对象数组，实体用 `traits: [{ on: { ... } }]`。实体 `behaviors` 仍用于 AI。
- `state` 用数组列出每个状态的有限取值，如 `state: { stage: [0, 1, 2] }`，首项为默认值。用 `computed` 定义派生值，通过 `self.computed` 读取。
- 方块用 `render(self)` 从 `self.state` 计算外观，用 `variants` 中的 `when` 判断条件。在 `onInteract(self, player, event)` 中用 `event.item?.is('minecraft:bone_meal')` 判断玩家主手是否持有骨粉。

AI 会看到玩法、项目摘要、资源路径和相关 SDK 声明。检查外部项目的脚本、依赖和生成结果后再运行。编译器的限制无法替代主机安全隔离。详见[编译记忆、诊断与手动接入](design.md)。

## 开发验证

在框架根目录运行 `npm install --prefix tools/dsh --package-lock=false --ignore-scripts` 和 `npm run test:plugins`。测试通过真实 DSH 工具定义注册入口、读取打包后的 Operit 清单和脚本，用本地文件与子进程模拟 Operit 宿主接口。临时项目完成跨插件编译和基岩版打包后自动清理。
