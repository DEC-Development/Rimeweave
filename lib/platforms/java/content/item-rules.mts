import type { ContentDefinitions } from "../../../compiler/content.mts";

// 仅在有对应规则时挂接原生铁砧和耐久处理，未声明的原版物品走游戏原逻辑。
export function javaItemRules(ns: string, content: ContentDefinitions, fabric: boolean, runtime = false) {
  const items = content.items.map(item => ({
    id: item.id,
    chance: item.durabilityDamageChance === "default" ? undefined : item.durabilityDamageChance,
    repair: Object.fromEntries((item.repair?.rates ?? []).flatMap(rate =>
      rate.items.map(material => [material, rate.fraction] as const))),
  })).filter(item => item.chance || Object.keys(item.repair).length);
  if (!items.length && !runtime) return;
  const name = ns + ".item-rules.mixins.json";
  const pkg = "rimeweave.mod_" + ns;
  const header = `package ${pkg}.rules;
import net.minecraft.world.item.*;
import net.minecraft.core.registries.BuiltInRegistries;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.*;
`;
  const sources: Record<string, string> = {};
  const id = (s: string) => {
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s)) throw Error("Invalid rule id " + s);
    return JSON.stringify(s);
  };
  const key = (i: (typeof items)[number]) => id(ns + ":" + i.id);
  // Vanilla fires PLACED_BLOCK with the final position after a successful placement.
  if (runtime) sources.ContentPlacementMixin = header + `
@Mixin(value=net.minecraft.advancements.critereon.ItemUsedOnLocationTrigger.class,remap=${fabric})
public abstract class ContentPlacementMixin {
  @Inject(method="trigger(Lnet/minecraft/server/level/ServerPlayer;Lnet/minecraft/core/BlockPos;Lnet/minecraft/world/item/ItemStack;)V",at=@At("TAIL"))
  private void ${ns}$placed(net.minecraft.server.level.ServerPlayer player, net.minecraft.core.BlockPos pos, ItemStack stack, CallbackInfo ci) {
    if ((Object)this == net.minecraft.advancements.CriteriaTriggers.PLACED_BLOCK)
      ${pkg}.GameEvents.placed(player, pos);
  }
}`;
  const damage = items.filter((i) => i.chance);
  if (damage.length) {
    const branches = damage.map((i) => {
      const { min, max } = i.chance!;
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max > 100 || min > max)
        throw Error("Invalid damage chance " + i.id);
      // 无耐久附魔时使用基岩最大磨损概率，耐久附魔交给 Java 原生处理。
      // 两版耐久附魔的曲线不同，需要在不同等级下另行验证。
      return `case ${key(i)} -> ${max};`;
    });
    sources.ContentWearMixin =
      header +
      `
@Mixin(value=ItemStack.class,remap=${fabric})
public abstract class ContentWearMixin{
 @ModifyVariable(method="hurtAndBreak(ILnet/minecraft/server/level/ServerLevel;Lnet/minecraft/server/level/ServerPlayer;Ljava/util/function/Consumer;)V",at=@At("HEAD"),argsOnly=true,ordinal=0)
 private int ${ns}$wear(int amount){
   var stack=(ItemStack)(Object)this;
   if(amount<=0)return amount;
   var id=BuiltInRegistries.ITEM.getKey(stack.getItem());
   if(!id.getNamespace().equals("${ns}"))return amount;
   var rng=java.util.concurrent.ThreadLocalRandom.current();
   int chance=switch(id.toString()){
     ${branches.join("\n")}
     default -> 100;
   };
   if(chance==100)return amount;
   int cost=0;
   for(int n=0;n<amount;n++)if(rng.nextInt(100)<chance)cost++;
   return cost;
 }
}`;
  }
  const repairs = items.filter((i) => Object.keys(i.repair).length);
  if (repairs.length) {
    const groups = new Map<string, typeof repairs>();
    for (const item of repairs) {
      const signature = JSON.stringify(item.repair);
      const group = groups.get(signature) ?? [];
      group.push(item);
      groups.set(signature, group);
    }
    const branches = [...groups.values()].map((group) => {
      const i = group[0];
      const rules = Object.entries(i.repair).map(([material, n]) => {
        if (!Number.isFinite(n) || n <= 0 || n > 1) throw Error("Invalid repair fraction " + i.id);
        return `case ${id(material)} -> ${n};`;
      });
      return `case ${group.map(key).join(",")} -> switch(material){${rules.join("")}default -> 0;};`;
    });
    sources.ContentAnvilMixin =
      header +
      `
@Mixin(value=net.minecraft.world.inventory.AnvilMenu.class,remap=${fabric})
public abstract class ContentAnvilMixin{
 @ModifyArg(method="createResult",at=@At(value="INVOKE",target="Ljava/lang/Math;min(II)I",remap=false),index=1)
 private int ${ns}$repair(int vanilla){
   var menu=(net.minecraft.world.inventory.AnvilMenu)(Object)this;
   var tool=menu.getSlot(0).getItem();
   var ingredient=menu.getSlot(1).getItem();
   String material=BuiltInRegistries.ITEM.getKey(ingredient.getItem()).toString();
   double fraction=switch(BuiltInRegistries.ITEM.getKey(tool.getItem()).toString()){
     ${branches.join("\n")}
     default -> 0;
   };
   if(fraction==0)return vanilla;
   int remaining=ingredient.isDamageableItem()?ingredient.getMaxDamage()-ingredient.getDamageValue():0;
   return remaining+(int)(tool.getMaxDamage()*fraction);
 }
}`;
  }
  // Fabric 1.21.1 scales both axes by 0.2 during use. Adjust only repeated uses with a declared modifier.
  const movementCases = fabric ? content.items.flatMap(item => {
    const use = item.use;
    return use?.repeatTicks && typeof use.movementModifier === "number"
      ? [`case ${id(ns + ":" + item.id)} -> ${use.movementModifier}f;`] : [];
  }) : [];
  const useMovement = movementCases.length ? header + `
import net.minecraft.client.player.LocalPlayer;
import org.objectweb.asm.Opcodes;
@Mixin(LocalPlayer.class)
public abstract class ContentUseMovementMixin {
  @Inject(method="aiStep",at=@At(value="FIELD",target="Lnet/minecraft/client/player/Input;forwardImpulse:F",opcode=Opcodes.PUTFIELD,shift=At.Shift.AFTER))
  private void ${ns}$useMovement(CallbackInfo ci) {
    var player=(LocalPlayer)(Object)this;
    float modifier=switch(BuiltInRegistries.ITEM.getKey(player.getUseItem().getItem()).toString()){
      ${movementCases.join("\n")}
      default -> 0.2f;
    };
    player.input.leftImpulse*=modifier/0.2f;
    player.input.forwardImpulse*=modifier/0.2f;
  }
}` : undefined;
  return {
    sources,
    useMovement,
    name,
    config: {
      required: true,
      minVersion: "0.8",
      package: pkg + ".rules",
      compatibilityLevel: "JAVA_21",
      mixins: Object.keys(sources),
      ...(useMovement ? { client: ["ContentUseMovementMixin"] } : {}),
      injectors: { defaultRequire: 1 },
    },
  };
}
