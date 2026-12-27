# Java AOT 编译器维护

[DEC-Development/TypeScriptCompiler](https://github.com/DEC-Development/TypeScriptCompiler/tree/rimeweave) 是 [ASDAlexander77/TypeScriptCompiler](https://github.com/ASDAlexander77/TypeScriptCompiler) 的公开 fork。`main` 用于跟踪上游，`rimeweave` 用于维护框架所需的修复。初始基线为 `v0.0-pre-alpha169`（`e4abe8a457a5f58289f662ad640942e530d46e0c`）。子模块记录实际选用的提交。

当前默认 Java 后端使用 Clang/LLVM。这个 fork 保留用于研究直接编译有类型的 TypeScript，正常构建不依赖它。维护编译器时从框架根目录执行以下命令。

```sh
git submodule update --init -- vendor/TypeScriptCompiler
git -C vendor/TypeScriptCompiler switch rimeweave
```

只需查看锁定版本时省略第二条命令。构建编译器前请阅读其 `README.md` 和 `docs/building.md`。编译器的 `3rdParty/llvm-project` 是独立的嵌套子模块，按上游构建说明获取。保留上游 MIT 许可证和版权声明，分发时另行核对第三方组件许可证。

修复先提交到编译器 fork，推送后再在 Rimeweave 中提交 `vendor/TypeScriptCompiler` 的指针更新。同步上游时在维护分支合入选定版本，避免丢失本地修复。

## 构建 Java 原生包

需要 Node.js、JDK 21、支持 C++20 的 `clang++` 和本机链接工具。Windows x64 使用 Visual Studio 的 C++ 工具和 Windows SDK。`JAVA_HOME` 应指向包含 JNI 头文件的 JDK。未设置时从 `javac` 查询。

```powershell
node lib/cli.mts build fabric --project examples/render --minecraft 1.21.1
```

运行时项目生成带 `-aot-系统-架构.jar` 后缀的包。玩家只需安装匹配平台的模组和对应加载器依赖。Fabric 示例需要 Fabric API。旧版同名模组应从游戏的 `mods` 目录移出。

## 生成代码与运行边界

`script.mts` 在构建阶段用 esbuild 合并 TypeScript 入口、SDK 和注册逻辑。`native.mts` 解析业务包及宿主适配代码，把函数、分支、循环和调用生成为 C++。`jvm.mts` 调用 Clang/LLVM 构建原生库。Java 启动时通过 JNI 初始化该库，并传递事件和 tick。构建缓存中的源码留在 `.rimeweave/jvm/`。

原生库静态包含框架的值类型、词法环境、集合、对象、JSON 和回调支持。每个 Runtime 持有独立堆，最外层宿主调用结束后回收不可达对象。模组没有脚本解释器、JIT 或 JavaScript 源码加载入口。Node.js 仍用于构建。

这是面向 SDK 和示例的语言子集。编译器遇到未支持的语法会报告打包后的位置。动态代码执行、完整 ECMAScript 内建对象和所有浏览器、Node.js API 均不在支持范围内。JDWP 仅调试 Java 宿主。
