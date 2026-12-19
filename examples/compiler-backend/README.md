# 给基岩编译器加一份构建信息

最小的后端扩展示例。项目先调用内置编译器，再往同一个行为包加入可供检查的 JSON。

[rules 模式](rimeweave.json) · 配置目标 `bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/compiler-backend
```

产物位于 `examples/compiler-backend/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 检查产物

1. 用解压工具打开 `dist/` 里的 `.mcaddon`，找到 `compiler_example_BP/build-info.json`。
2. 核对 `backend` 为 `project-bedrock-1.21.50`，再查看 `minecraft` 字段记录的目标版本。此示例把基岩版本范围设为 `>=1.21.50 <1.22`。
3. 在新测试世界启用该包，首次进入时可看到 `Built with a project compiler backend`。

自定义替换仅针对基岩后端。构建其他目标时不会添加这份文件。

## 从哪里改

[项目配置](rimeweave.json) 中的 `compilerModules` 加载[自定义后端](compilers/bedrock.mts)。`replaces` 指向原后端，`base.compile` 保留原有打包流程。[主规则](src/main.mts) 只负责首次进入的消息。
