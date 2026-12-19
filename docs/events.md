# 跨平台游戏事件设计

事件接口以游戏行为为单位，必须同时说明发生时机、所在端、可用字段与能否阻止行为。事件名称相似并不证明它们具有相同语义：例如玩家进入连接、实体加载和玩家出生是不同的事件。

## 平台依据

- 基岩 Script API 把世界事件分成 before 和 after；before 回调存在受限执行环境，不能任意修改世界。不同版本的 `@minecraft/server` 能力不同，当前 SDK 目标为 1.16.0，不应直接假定最新版事件可用。[官方事件说明](https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/events?view=minecraft-bedrock-stable)
- Fabric 使用各个 API 的回调；有些交互通过 `ActionResult` 表达继续、处理或拒绝，注册时机和服务端、客户端必须逐项核对。[Fabric 事件说明](https://github.com/FabricMC/fabric-docs/blob/main/versions/1.21.4/develop/events.md)
- NeoForge 区分游戏总线和模组生命周期总线；部分事件可取消或设置结果，监听器优先级和逻辑端也会影响行为。[NeoForge 1.21.1 事件说明](https://docs.neoforged.net/docs/1.21.1/concepts/events/)
- Forge 使用 MinecraftForge 游戏事件总线，伤害前事件使用 `LivingHurtEvent`，方块破坏使用 `BreakEvent`。LeviLamina 的 LSE 监听器通过同步返回 `false` 实现原生拦截。[Forge 事件](https://docs.minecraftforge.net/en/1.21.x/concepts/events/) · [LegacyScriptEngine 事件](https://github.com/LiteLDev/LegacyScriptEngine/tree/v0.16.1/docs/apis/EventAPI)
- 网易 ModSDK 按命名空间、系统和事件名注册并反注册 Python 回调，事件参数和取消字段不统一。当前 TS 运行时尚未接入，不能仅凭事件名称宣称可用。[ModSDK 事件接口](https://github.com/MCNeteaseDevs/mc-netease-sdk/blob/main/1-ModAPI/%E6%8E%A5%E5%8F%A3/%E9%80%9A%E7%94%A8/%E4%BA%8B%E4%BB%B6.md)

## 统一契约

面向脚本的公共事件应按服务端游戏行为定义，而非直接暴露平台总线。监听函数返回可重复调用的取消订阅函数；同一运行时关闭时释放自己的监听器。每个事件都明确标注 before / after，after 事件不提供取消方法；只有经过逐平台验证能同步阻止相同行为的 before 事件才提供取消接口。同步取消回调不得被排队、延迟或转成 Promise 后执行。

事件数据使用稳定的 ID、类型和必要快照；实体实例在卸载后可能失效。销毁、死亡、区块卸载和断线必须分别表示。需要修改世界的回调应在对应平台允许的阶段执行，而不是隐式改变 before 回调语义。

事件类型按能力注册，未实现时订阅必须明确失败或通过能力查询发现，不能返回一个永远不会触发的成功订阅。全局事件使用单个共享原生订阅分发到当前运行时内的监听器，并在最后一个订阅被移除时释放；高频事件避免每个实体一条全世界轮询。

## 公共接口

```ts
import { events, world } from "@dec-development/rimeweave/runtime";

events.player.join.subscribe(({ player }) => world.sendMessage(`欢迎 ${player.name}`));
const unsubscribe = events.block.break.before.subscribe(event => {
  if (event.block.typeId === "minecraft:diamond_block") event.cancel();
});
```

| 事件 | Fabric | NeoForge | Forge | 国际基岩 | LeviLamina (LSE Node) | 网易 |
| --- | --- | --- | --- | --- | --- | --- |
| `player.join` | JOIN | PlayerLoggedInEvent | PlayerLoggedInEvent | playerJoin | onJoin | — |
| `player.leave` | DISCONNECT | PlayerLoggedOutEvent | PlayerLoggedOutEvent | playerLeave | onLeft | — |
| `block.break.before` | BEFORE | BreakEvent | BreakEvent | beforeEvents.playerBreakBlock | onDestroyBlock | — |
| `block.break.after` | AFTER | — | — | afterEvents.playerBreakBlock | — | — |
| `block.interact.before` | UseBlockCallback | RightClickBlock | RightClickBlock | beforeEvents.playerInteractWithBlock | onUseItemOn | — |
| `item.use.before` | UseItemCallback | RightClickItem | RightClickItem | beforeEvents.itemUse | onUseItem | — |
| `item.use.after` | — | — | — | afterEvents.itemUse | — | — |
| `system.tick` | END_SERVER_TICK | ServerTickEvent.Post | ServerTickEvent.Post | runInterval | onTick | — |

LeviLamina 默认使用 Script API，事件映射与国际基岩列一致。显式选择 `levilaminaRuntime: "node"` 时使用表中的 LSE Node 列。

每个领域的事件对象提供 `supported` 属性及 `subscribe` 方法，IDE 能自动推导不同阶段的事件参数。需要按名称动态选择事件时，可使用 `events.supports(name)` 和 `events.on(name, listener)`。NeoForge 的 BreakEvent 发生于破坏之前，无法保证破坏成功，所以暂未公开 `block.break.after`。基岩在最后一个监听移除时解除 SAPI 订阅，Java 的加载器回调随模组存在，并仅向仍有订阅的运行时发送数据。`system.tick` 的计数从第一条订阅激活后的首个 tick 开始，全部取消后重新订阅会从 1 开始。

玩家连接只表示连接进入服务器，不保证玩家实体已经可操作。方块破坏前监听提供不可变快照和同步的 `cancel()`，基岩在 before 回调中限制世界修改。网易 TS 运行时仍需接入。可运行的示例放在 [examples/runtime](../examples/runtime/src/main.mts)。
