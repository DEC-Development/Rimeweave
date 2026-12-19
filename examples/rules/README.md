# 第一次进入世界

用两个原生规则实现一次性欢迎礼。这个项目不需要手写运行时事件循环。

[rules 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`netease`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/rules
```

产物位于 `examples/rules/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

1. 使用此前未进入这个测试世界的玩家，给背包留一个空位。
2. 首次进入时会收到欢迎语和 3 个雪球。
3. 等到下一次 100 刻检查，玩家会收到扔雪球提示。继续等待一个周期，提示不会重复。

老玩家重进同一存档不会再次触发 `firstSeen`。复测可以新建测试世界。

## 从哪里改

[主规则](src/main.mts) 先打上 `welcome` 标签，再由 `every` 检查并清除标签。修改雪球数量或检查周期后重新构建。
