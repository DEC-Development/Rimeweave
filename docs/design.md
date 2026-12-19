# 用 Markdown 描述 Minecraft 玩法

在 Rimeweave 的 Markdown 项目里，作者维护 `design/` 和 `assets/`。Markdown 是玩法的源码，TypeScript 是可检查、可重建的中间产物。生成阶段可以调用不同 Agent，后续的类型检查、原生注册和打包都复用现有编译器。

## 第一个项目

准备 Node.js 22.18+、npm，以及已登录并加入 PATH 的 Codex CLI 或 Claude Code。从 SDK 根目录运行以下命令。

```sh
npm ci
node lib/cli.mts agents
node lib/cli.mts create ../SnowPost --design
cd ../SnowPost
npm install
npm run check
npm run preview -- 500
npm run build -- bedrock
```

创建的 [脚手架](../lib/project/create.mts) 只包含一条风雪预警。预览时 Alex 应在第 100、200、300 tick 各收到一次提醒，之后保持安静。`npm run build` 默认同时构建 Fabric、NeoForge 和国际基岩版，产物在 `dist/`。Java 目标需要 JDK 21、curl 和首次 Gradle 依赖下载。

已有项目可以在 `rimeweave.json` 里设置 `"mode": "runtime"` 和 `"entry": "design"`。这个入口会读取整个设计目录。使用 TypeScript 入口的项目仍从原入口构建。两种入口各自定义一套玩法。

## 源文件约定

```text
SnowPost/
  rimeweave.json
  tsconfig.json
  design/
    station.md
    visitors.md
  assets/
  .rimeweave/design/
  dist/
```

以 UTF-8 保存，`design/` 下可按主题建子目录。编译器按相对路径和行号读取所有 `.md` 文件，首次编译读取完整设计，之后按章节复用已验证的逻辑。

- 每个文件以一个 `# 标题` 开始。用 `## 玩法名称` 分组，组名在同一文件内唯一。
- 每个非空正文行是一条可定位的描述。支持普通段落和 `- `、`* `、`+ ` 列表。一个行为可以占多行，例如把触发条件和停止条件分别写明。
- 写清谁在什么条件下做什么。对时间、坐标、次数和例外给出边界。需要贴图或模型时，写出 `assets/` 下的相对路径。设计目录只放玩法，代码围栏、说明文档和草稿放在目录外。

```md
# 雪原驿站

## 风雪预警

每过 100 tick 给每个在线玩家单独发送「{玩家名}，风雪将至！」。
总共发送三轮，空服也算一轮，第三轮之后停止。

## 路标保护

禁止玩家破坏 Y 坐标大于等于 80 的海晶灯（minecraft:sea_lantern）。
```

## 生成与缓存

在 VS Code 的 Rimeweave 侧边栏选择项目，在“Markdown 玩法”下切换 Agent。自动模式按 Codex CLI、Claude Code 的顺序检测可执行文件。显式选择的 Agent 不可用时会报错。侧边栏选择保存在本机项目的 `.rimeweave/design/agent`，也可用 `RIMEWEAVE_AGENT` 覆盖，命令行 `--agent` 优先级最高。

| 操作 | 命令 |
| --- | --- |
| 检查结构、需求覆盖和生成代码类型 | `npm run check` |
| 生成并检查，优先复用缓存 | `npm run generate` |
| 使用指定 Agent 重做 | `npm run generate -- --force --agent claude` |
| 只构建一个平台 | `npm run build -- fabric --agent codex` |
| 保存后重新构建 | `npm run dev` |

普通编辑只在本地解析结构。生成、检查、构建、预览和游戏调试在缓存缺失时会调用 Agent，热编译开启后保存也可能发起请求。请求包含玩法正文和位置、项目 ID、目标、配置的游戏版本、资源文件名、SDK 契约、事件支持表和 [Skill](../skills/rimeweave-design/SKILL.md)。调用消耗所选服务的额度。Codex 使用独立临时目录、只读沙箱和 `--ignore-user-config`，使用现有登录凭据和服务默认模型。Claude Code 使用无工具的打印模式。成功后，同一份输入可以离线复用生成结果。重新生成可能得到不同实现，建议核对实际游戏行为。

`.rimeweave/design/` 内按输入摘要保存 JSON 答复，按内容生成 `.mts` 和 `.mts.map.json`。映射记录生成代码行区间和原文编号。Markdown、目标、资源路径、Skill、协议和 SDK 契约参与缓存键。换 Agent 后要比较结果可点“重新生成脚本”。生成期间改动设计会使旧请求失效。每次使用缓存仍做类型检查。生成的脚本具有游戏逻辑，运行预览或加载模组前应检查来自外部的脚本。

### 项目记忆如何参与编译

`.rimeweave/design/memory.json` 记录最近通过类型检查的项目概述、原句、代码块、行为摘要和 `dependsOn` 依赖。记忆由项目本地管理，切换 Agent 也能复用。这个目录含有设计原文和生成代码，默认由 Git 忽略。

1. 输入完全一致时直接读缓存。只变动空行或列表缩进时重新计算位置，复用已有逻辑。
2. 文件路径和 `##` 标题共同标识一节。正文或一级标题变化会使对应章节失效。共用代码块及依赖这些章节的规则一起失效，直到依赖关系稳定。除了模型标出的语义依赖，编译器还会通过 TypeScript 符号解析记录跨章节的变量、类型与函数引用。
3. 增量请求提供新的原句编号、改动的正文、旧项目概述和保留规则的摘要。常用运行时契约随请求提供，其他声明按内容选取。Agent 可以对保留规则报冲突，但只能给需要更新的规则提交代码。
4. 编译器合并导入、重排编号并再次检查整份代码。语义诊断、缺漏和类型错误不会覆盖上一次通过检查的记忆。删除章节也会移除对应的代码。SDK、Skill、生成协议、目标、版本或资源清单变化时重新编译整个设计。

摘要和依赖由模型提取，可能遗漏隐含关联。改动共享状态、出现不符合预期的交互或需要完整 SDK 时，运行 `npm run generate -- --force` 重新理解全项目。清空 `.rimeweave/design/` 会同时清除本地记忆和 Agent 偏好。

### Markdown 语言服务器

VS Code 插件内置 Rimeweave Markdown 语言服务器。其他编辑器可将 `rimeweave lsp` 配置为标准输入输出的 LSP 命令，匹配 `**/design/**/*.md`，继续使用 Markdown 语法高亮。服务器按最近的 `rimeweave.json` 识别 `entry: "design"`，支持增量文本同步、章节符号、补全、悬停与诊断。请转发 `design/**/*.md`、`rimeweave.json` 和 `.rimeweave/design/diagnostics.json` 的文件变动。只有当前所有文件与编译时的摘要一致才展示编译诊断。

## 从红线回到原句

把“允许所有玩家破坏 Y 坐标大于等于 80 的海晶灯。”追加到上面的路标保护段落，再点击“检查项目”。Agent 应指出同一范围同时要求禁止和允许，编辑器在两条原文上标红。在其中一行限定例外，或删除冲突要求，再次检查。可以通过“问题”面板跳到文件和行。

| 编号 | 来源 |
| --- | --- |
| RW101–103 | 本地语法，例如缺少标题、重复分组或空章节 |
| RW201 | Agent 判断规则矛盾、缺少关键参数或平台无法实现 |
| RW202 | 生成结果遗漏了某一条描述 |
| RW301–302 | 对应代码段未通过类型检查或使用了受限调用 |
| RW401 | 平台校验错误中可定位的声明 ID 或资源 |

语义判断取决于模型。原文编号覆盖可以检查遗漏，无法证明每一条实现都符合作者意图。无法关联原句的构建工具、网络和依赖错误保留在终端。Node 预览只模拟部分运行时能力，进出服和方块交互等事件需要在游戏中验证。

## 接入其他 Agent

[DSH 和 Operit 插件](agent-plugins.md) 使用增量协议。`rimeweave design-request --incremental` 输出 `revision`、`prompt`、`reused` 和 `total`。将模型答复交给 `rimeweave generate --stdin --revision <revision>`，过期请求会被拒绝。`prompt` 为空时直接检查或构建。若希望在缺少缓存时停止，设置环境变量 `RIMEWEAVE_CACHE_ONLY=1`。


从 SDK 根目录运行 `node lib/cli.mts design-request -p examples/design`，把完整输出交给支持长上下文的 Agent。输入已包含 Skill 和 [JSON 协议](../skills/rimeweave-design/response.schema.json)。每段代码的 `sources` 必须引用本次请求中的正文编号。遇到语义问题时返回 `diagnostics`，其 `source` 指向出错原句。只导入与当前设计对应的可信答复。

```powershell
Get-Content -Raw -Encoding UTF8 answer.json | node lib/cli.mts generate -p examples/design --stdin
node lib/cli.mts build -p examples/design
```
