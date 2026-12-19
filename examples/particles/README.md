# 雪花与喷泉

同一条时间轴播放用 TypeScript 定义的雪花和导入的 Snowstorm 喷泉。

[runtime 模式](rimeweave.json) · 配置目标 `fabric`、`neoforge`、`bedrock`、`forge`、`levilamina`

## 构建

在仓库根目录首次运行 `npm ci`，然后构建示例。

```sh
node lib/cli.mts build bedrock -p examples/particles
```

产物位于 `examples/particles/dist/`。基岩版导入 `.mcaddon`，在测试世界启用行为包和资源包。其他目标可将命令里的 `bedrock` 换成上方的目标名，详见[示例总览](../README.md)。

## 进游戏试一试

在允许使用命令的测试世界中依次执行。

```mcfunction
/tp @s 0 80 -6
```

在主世界的创造飞行模式下前往测试点，朝 Z 增大的方向看。确保 `(0, 80, 0)` 附近有可见空间。

每 200 刻循环一次。第 100 刻在原点上方播放雪花和琴音，第 200 刻再次播放，并在 `(3, 80, 0)` 加入喷泉。粒子在固定坐标生成，不会随玩家移动。

## 从哪里改

[发射器](src/particles.mts) 接收 `scale` 和 `count`，风力由脚本更新。[主脚本](src/main.mts) 负责时序、声音与 `particles.setLimits`。调整 `center` 即可把演示移动到自己的测试场。
