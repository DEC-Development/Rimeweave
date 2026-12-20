# 冬诗 · 生命与法力

[main.mts](src/main.mts) 读取玩家数据并组合界面，[vitals.mts](src/vitals.mts) 负责血条、法力水晶和两个技能图标。所有布局和动画都用 TypeScript 编写。

在仓库根目录启动实时预览。

```powershell
node lib/cli.mts hud-preview -p examples/winter-hud
```

- 把 `health` 从 16 调到 2。血条用 6 刻缓出，同时闪白。单次损失超过最大生命的一半时，旧血量停留 20 刻，再用 6 刻收回。
- 改回 15 后连续下调，观察补间从当前画面继续。生命值低于或等于 25% 时数字变成橙色。
- `mana` 在 0 到 100 之间变化，`weapon`、`armor`、`experience` 在 0 到 1 之间变化。水晶、两个技能图标和经验环分别从下往上填充。

```powershell
node lib/cli.mts build -p examples/winter-hud
```

示例目标为国际基岩、Fabric 和 NeoForge。打开世界后自动显示。生命和经验取自游戏。法力和冷却读取玩家数据 `mana`、`weaponReady`、`armorReady`，没有技能系统写入时默认为满。要在自己的技能回调中消耗法力并开始冷却，可以这样写。

```ts
player.data.set("mana", 26);
player.data.set("weaponReady", 0);
```

技能系统负责更新冷却比例。更改玩家数据后无需调用界面刷新。

## 美术来源

[贴图](assets/textures/winter) 来自 ThePoetryOfWinter 项目的 `src/TPOW/WPR/textures/wb_ui`，沿用原项目授权。外框和图标来自 `layout0_all`、`layout0_1`，血条来自 `hl_bg` 系列，水晶、经验环与冷却分别来自 `fl_bg`、`hr_bg`、`eq_bg`、`ar_bg`。替换素材时修改组件中的 `Image` 引用即可。
