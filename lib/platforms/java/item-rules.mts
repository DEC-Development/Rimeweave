import type { ContentDefinitions } from "../../compiler/content.mts";

// 仅在有对应规则时挂接原生酿造台、铁砧和耐久处理，未声明的原版物品走游戏原逻辑。
export function javaItemRules(ns: string, content: ContentDefinitions, fabric: boolean) {
  const items = content.items.filter((i) => i.javaRules);
  if (!items.length) return;
  const name = ns + ".item-rules.mixins.json";
  const pkg = "rimeweave.mod_" + ns;
  const header = `package ${pkg}.rules;
import net.minecraft.world.item.*;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.item.alchemy.*;
import net.minecraft.core.component.DataComponents;
import net.minecraft.resources.ResourceLocation;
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
  const brewing = items.filter((i) => i.javaRules?.brew);
  if (brewing.length) {
    const branches = brewing.map((i) => {
      const out = i.javaRules!.brew!;
      const result = out.startsWith("minecraft:potion_type:")
        ? `PotionContents.createItemStack(Items.POTION,BuiltInRegistries.POTION.getHolder(ResourceLocation.parse(${id(out.replace("potion_type:", ""))})).orElseThrow())`
        : `new ItemStack(BuiltInRegistries.ITEM.get(ResourceLocation.parse(${id(out)})))`;
      return `case ${key(i)} -> ${result};`;
    });
    sources.ContentBrewMixin =
      header +
      `
@Mixin(value=PotionBrewing.class,remap=${fabric})
public abstract class ContentBrewMixin {
 @Unique private static ItemStack ${ns}$result(ItemStack ingredient){
   return switch(BuiltInRegistries.ITEM.getKey(ingredient.getItem()).toString()){
     ${branches.join("\n")}
     default -> ItemStack.EMPTY;
   };
 }
 @Unique private static boolean ${ns}$awkward(ItemStack in){
   return in.is(Items.POTION)&&in.getOrDefault(DataComponents.POTION_CONTENTS,PotionContents.EMPTY).is(Potions.AWKWARD);
 }
 @Inject(method="isIngredient",at=@At("HEAD"),cancellable=true)
 private void ${ns}$ingredient(ItemStack in,CallbackInfoReturnable<Boolean> ci){
   if(!${ns}$result(in).isEmpty())ci.setReturnValue(true);
 }
 @Inject(method="hasMix",at=@At("HEAD"),cancellable=true)
 private void ${ns}$canMix(ItemStack in,ItemStack reagent,CallbackInfoReturnable<Boolean> ci){
   if(${ns}$awkward(in)&&!${ns}$result(reagent).isEmpty())ci.setReturnValue(true);
 }
 @Inject(method="mix",at=@At("HEAD"),cancellable=true)
 private void ${ns}$mix(ItemStack reagent,ItemStack in,CallbackInfoReturnable<ItemStack> ci){
   if(!${ns}$awkward(in))return;
   ItemStack result=${ns}$result(reagent);
   if(!result.isEmpty())ci.setReturnValue(result);
 }
}`;
  }
  const damage = items.filter((i) => i.javaRules?.chance);
  if (damage.length) {
    const branches = damage.map((i) => {
      const { min, max } = i.javaRules!.chance!;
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
  const repairs = items.filter((i) => Object.keys(i.javaRules?.repair ?? {}).length);
  if (repairs.length) {
    const groups = new Map<string, typeof repairs>();
    for (const item of repairs) {
      const signature = JSON.stringify(item.javaRules!.repair);
      const group = groups.get(signature) ?? [];
      group.push(item);
      groups.set(signature, group);
    }
    const branches = [...groups.values()].map((group) => {
      const i = group[0];
      const rules = Object.entries(i.javaRules!.repair!).map(([material, n]) => {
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
  return {
    sources,
    name,
    config: {
      required: true,
      minVersion: "0.8",
      package: pkg + ".rules",
      compatibilityLevel: "JAVA_21",
      mixins: Object.keys(sources),
      injectors: { defaultRequire: 1 },
    },
  };
}
