# 网易 ModSDK 运行时实验

这个目录是独立原型，尚未接入 SDK 主构建。它把 TypeScript 编译为 ES5，交给 Python 2.7 下的 Js2Py 解释执行。`host.py` 模拟世界与玩家，`modsdk_host.py` 展示对应 ModSDK 工厂 API 的适配方式，`test_modsdk.py` 使用模拟 ModSDK 验证调用链。

在仓库根目录安装项目 npm 依赖并准备 Python 2.7：

```powershell
npm ci
python2 -m pip install -r research/netease-runtime/requirements.txt
node research/netease-runtime/build.mts
python2 research/netease-runtime/host.py
python2 research/netease-runtime/test_modsdk.py
```

测试会执行两个定时回调，验证闭包变量、玩家列表、消息和 Python 方法调用。两个 Python 测试都应该输出 PASS。实验可使用隔离环境安装依赖，生成的 `sample.generated.js` 不提交。

已用 Windows CPython 2.7.18 与 requirements 中的依赖版本运行测试。Python 和 JS 之间的玩家对象以及方法调用在模拟环境中可用。Minecraft 网易客户端、MC Studio 和真实 ModSDK 的模块导入、执行权限、线程、重新加载和各 API 行为均未验证，因此不得将此示例当作生产可用的网易包。

`Js2Py` 0.56 及其依赖使用 `os`、`subprocess`、动态执行等能力。ModSDK 的受限 Python 环境可能不允许这些模块。其依赖的打包、导入与授权仍需在实际运行环境确认。TypeScript 降级只转换语法，`Promise`、`Map` 等标准库没有自动垫片。JS 和 Python 之间的数值、异常、复杂对象、回调生命周期及性能均需要进一步验证。`runtime.mts` 是本实验的最小接口，尚未与正式 SDK API 和构建器联通。

相关资料包括 [ModSDK 服务端系统模板](https://github.com/MCNeteaseDevs/modsdk_mcp_server/blob/main/modsdk_mcp/templates.py)、[世界接口索引](https://github.com/EaseCation/netease-modsdk-wiki/blob/main/docs/mcdocs/1-ModAPI/%E6%8E%A5%E5%8F%A3/%E4%B8%96%E7%95%8C/%E7%B4%A2%E5%BC%95.md)、[Js2Py 0.56 发布文件](https://pypi.org/project/Js2Py/0.56/) 和 [ModSDKSpring 关于 os 限制的说明](https://github.com/CreatorMC/MODSDKSping)。
