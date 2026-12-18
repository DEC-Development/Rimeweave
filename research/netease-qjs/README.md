# 网易 QuickJS 嵌入实验

这个实验将 TypeScript 打包成 JavaScript，在 Windows x64 的 Python 2.7 进程内通过 ctypes 加载 QuickJS DLL，并用模拟的 ModSDK 工厂接口验证玩家列表、消息、命令、定时器及异常传递。它没有接入 SDK 主构建，**没有在网易游戏或真实 ModSDK 中运行过**。

在仓库根目录，安装项目 npm 依赖，并准备 Windows x64 Python 2.7 和 MinGW GCC：

```powershell
git -c http.proxy= -c https.proxy= clone https://github.com/bellard/quickjs.git .rimeweave/netease-quickjs-src
git -C .rimeweave/netease-quickjs-src checkout 6daaa0f12ac4614ffe81376f6f86cc962d4693e7
Set-Content .rimeweave/quickjs-config.h '#define CONFIG_VERSION "experimental"'
gcc -shared -O0 -include .rimeweave/quickjs-config.h -I .rimeweave/netease-quickjs-src research/netease-qjs/bridge.c .rimeweave/netease-quickjs-src/quickjs.c .rimeweave/netease-quickjs-src/dtoa.c .rimeweave/netease-quickjs-src/libregexp.c .rimeweave/netease-quickjs-src/libunicode.c .rimeweave/netease-quickjs-src/cutils.c -o .rimeweave/netease-qjs.dll -lm
node research/netease-qjs/build.mts
python2 research/netease-qjs/smoke.py .rimeweave/netease-qjs.dll .rimeweave/netease-qjs-sample.js
```

当前这台机器的 GCC 在 `-O2` 下生成的汇编无法通过 assembler，以上实验使用 `-O0`，不适合用于性能结论。QuickJS 使用上游 MIT 许可证；此实验不分发其源码或 DLL。

这只能证明普通 CPython 和模拟 API 的同步调用链。网易 ModSDK 是否允许导入 ctypes、加载自带 DLL、动态代码执行、使用游戏线程，以及 Android/iOS 的可行性均未知。实体、调试器、热加载、完整 API、资源限制和崩溃隔离尚未实现；DLL 调用失败、平台架构或 Python ABI 不匹配都会使方案不可用。需要在官方 ModPC 开发环境验证权限和生命周期后才能决定是否接入正式产品。
