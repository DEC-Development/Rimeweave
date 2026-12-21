# 冬境 · 自定义维度

2.0 调整了地形尺度和结构分布。请用新世界体验，旧世界已生成的区块会保留，旧版未完成的区块可能无法续写。无需跑图寻找第一个村庄，从入口往东南走到 X 56、Z 56 即可。雪松村的房屋、市集和街道由 [village.mts](src/village.mts) 拼装。国际基岩版会分批生成村民、铁傀儡和羊，离开再回来不会自动补充死亡的居民。

国际基岩版可直接输入 `/rw:go` 进入冬境，再输入一次返回主世界出发点附近。无需门框、钥匙或作弊权限。请在脚下有安全落点的位置使用。首次进入需要等待入口生成。

使用传送门时，从主世界出发，用黑曜石搭一扇**外宽 4 格、高 5 格**的竖直门。四个角都要补齐，里面留 2×3 格空气，不要点火。主手拿紫水晶碎片，站到门内底边。维度入口在冬境的 (8, 64, 7)。转身找门，冷却结束后持同一把钥匙走进门框返回。原门被拆除或落点被堵时传送会中止。

建议用空白测试世界。基岩版双击与游戏版本对应的 mcaddon 导入，启用行为包。Fabric 1.21.1 需要 Fabric API，NeoForge 使用 21.1.x。网易使用 ModSDK 行为包。首次构建 Java 目标需要 JDK 21 和 curl。

在框架根目录运行

```sh
node lib/cli.mts world-preview winter -p examples/worldgen --seed winter-01
node lib/cli.mts build bedrock -p examples/worldgen
node lib/cli.mts build -p examples/worldgen
```

打开 `dist/winter.world.html` 查看地形、群系和写入压力。点击地图查看最近的遗迹，点击图例可突出单个群系。预览的种子只用于这一次采样，游戏默认用存档种子。需要锁定布局时在 `terrain` 中指定 `seed`，例如 `seed: "winter-01"`。

- [main.mts](src/main.mts) 配置气候、地貌、遗迹、植被、矿脉与入口。
- [structures.mts](src/structures.mts) 定义灯塔、断塔、拱门、三种松树、倒木、灌木和冰岩。
- [世界生成指南](../../docs/worldgen.md) 介绍各平台的执行方式、预算和限制。

基岩版通过脚本在已加载区块上补地形，快速飞行时可能看见尚未生成的边界。不要在已有建筑的维度上首次启用生成器。测试新算法请新建世界或更换维度 ID，已完成区块会保留。
