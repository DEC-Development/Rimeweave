import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import type { Files } from "../../../build/artifacts.mts";
import {
  enchantmentPlan,
  javaAttributes,
  javaOperations,
} from "../../../compiler/status/validate.mts";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function javaEffectFields(c: Config, content: ContentDefinitions, neo: boolean) {
  return (content.effects ?? []).map((e, index) => {
    const type = `new net.minecraft.world.effect.MobEffect(net.minecraft.world.effect.MobEffectCategory.${(e.category ?? "neutral").toUpperCase()},${e.color ?? 0xffffff}){}`;
    const modifiers = (e.modifiers ?? [])
      .flatMap((m, i) =>
        typeof m.attribute === "string"
          ? [
              `.addAttributeModifier(net.minecraft.world.entity.ai.attributes.Attributes.${javaAttributes[m.attribute][0]},ResourceLocation.parse("${c.id}:effect/${e.id}/${i}"),${m.amount}d,net.minecraft.world.entity.ai.attributes.AttributeModifier.Operation.${javaOperations[m.operation][0]})`,
            ]
          : [],
      )
      .join("");
    return neo
      ? `static final Supplier<net.minecraft.world.effect.MobEffect> EFFECT_${index}=EFFECTS.register("${e.id}",()->${type}${modifiers});`
      : `static final net.minecraft.world.effect.MobEffect EFFECT_${index}=Registry.register(BuiltInRegistries.MOB_EFFECT,ResourceLocation.parse("${c.id}:${e.id}"),${type}${modifiers});`;
  });
}
export function javaStatusResources(c: Config, content: ContentDefinitions, files: Files) {
  const effects = content.effects ?? [],
    enchants = content.enchantments ?? [];
  if (!effects.length && !enchants.length) return;
  const langPath = `assets/${c.id}/lang/en_us.json`,
    lang: Record<string, string> = files[langPath] ? JSON.parse(String(files[langPath])) : {};
  const json = (path: string, value: object) => {
    files[path] = JSON.stringify(value, null, 2);
  };
  for (const e of effects) {
    lang[`effect.${c.id}.${e.id}`] = e.displayName ?? e.id;
    if (e.icon) {
      const icon = e.icon.endsWith(".png") ? e.icon : e.icon + ".png";
      files[`assets/${c.id}/textures/mob_effect/${e.id}.png`] = readFileSync(
        join(c.root, "assets", icon),
      );
    }
  }
  const normal: string[] = [],
    treasure: string[] = [],
    curses: string[] = [];
  for (const e of enchants) {
    const plan = enchantmentPlan(c, content, e),
      key = `enchantment.${c.id}.${e.id}`,
      tag = `${c.id}:enchantable/${e.id}`;
    lang[key] = e.displayName ?? e.id;
    json(`data/${c.id}/tags/item/enchantable/${e.id}.json`, { replace: false, values: plan.items });
    const modifiers = (e.modifiers ?? []).flatMap((m, i) =>
      typeof m.attribute === "string"
        ? [
            {
              attribute: javaAttributes[m.attribute][1],
              id: `${c.id}:enchant/${e.id}/${i}`,
              amount: { type: "minecraft:linear", base: m.amount, per_level_above_first: m.amount },
              operation: javaOperations[m.operation][1],
            },
          ]
        : [],
    );
    json(`data/${c.id}/enchantment/${e.id}.json`, {
      description: { translate: key },
      supported_items: "#" + tag,
      primary_items: "#" + tag,
      weight: e.weight ?? 10,
      max_level: e.maxLevel,
      min_cost: { base: 5, per_level_above_first: 8 },
      max_cost: { base: 30, per_level_above_first: 8 },
      anvil_cost: e.anvilCost ?? 1,
      slots: [plan.slot],
      effects: modifiers.length ? { "minecraft:attributes": modifiers } : {},
    });
    (e.treasure ? treasure : normal).push(c.id + ":" + e.id);
    if (e.curse) curses.push(c.id + ":" + e.id);
  }
  for (const [tag, values] of [
    ["non_treasure", normal],
    ["treasure", treasure],
    ["curse", curses],
    ["tradeable", [...normal, ...treasure]],
  ] as const)
    if (values.length)
      json(`data/minecraft/tags/enchantment/${tag}.json`, { replace: false, values });
  json(langPath, lang);
}

/** Native common game operations shared by the Fabric and NeoForge generated access class. */
export const javaStatusOperations = `
  private static net.minecraft.world.entity.ai.attributes.AttributeInstance attribute(LivingEntity e,String name){
    var type=switch(name){${Object.entries(javaAttributes)
      .map(([k, v]) => `case "${k}"->net.minecraft.world.entity.ai.attributes.Attributes.${v[0]};`)
      .join(
        "",
      )}default->throw new IllegalArgumentException("Unknown attribute: "+name);};return e.getAttribute(type);
  }
  private static Object statusOperation(MinecraftServer server,LivingEntity entity,String op,JsonObject a){
    if(op.startsWith("attribute.")){
      var attr=attribute(entity,str(a,"attribute"));if(op.equals("attribute.get"))return attr==null?null:Map.of("base",attr.getBaseValue(),"value",attr.getValue(),"writable",true);
      if(attr==null)throw new IllegalArgumentException("Entity has no attribute");
      switch(op){case "attribute.base":attr.setBaseValue(num(a,"value"));break;case "attribute.modifier":{var m=a.getAsJsonObject("modifier");var operation=switch(str(m,"operation")){${Object.entries(
        javaOperations,
      )
        .map(
          ([k, v]) =>
            `case "${k}"->net.minecraft.world.entity.ai.attributes.AttributeModifier.Operation.${v[0]};`,
        )
        .join(
          "",
        )}default->throw new IllegalArgumentException("Invalid operation");};attr.addOrReplacePermanentModifier(new net.minecraft.world.entity.ai.attributes.AttributeModifier(ResourceLocation.parse(str(m,"id")),num(m,"amount"),operation));break;}case "attribute.remove":attr.removeModifier(ResourceLocation.parse(str(a,"modifierId")));break;default:throw new IllegalArgumentException("Unknown attribute operation");}
      if(entity.getHealth()>entity.getMaxHealth())entity.setHealth(entity.getMaxHealth());return true;
    }
    if(op.startsWith("effect.")){
      var holder=BuiltInRegistries.MOB_EFFECT.getHolder(ResourceLocation.parse(str(a,"typeId"))).orElseThrow();var old=entity.getEffect(holder);
      if(op.equals("effect.get"))return old==null?null:Map.of("duration",old.getDuration(),"amplifier",old.getAmplifier());
      if(op.equals("effect.remove"))return entity.removeEffect(holder);
      var effect=new MobEffectInstance(holder,integer(a,"duration",1),integer(a,"amplifier",0),false,true,true);
      if(!entity.canBeAffected(effect))return false;
      if(old!=null&&old.getDuration()==effect.getDuration()&&old.getAmplifier()==effect.getAmplifier())return true;
      MobEffectInstance previous=old==null?null:new MobEffectInstance(old);if(old!=null)entity.removeEffect(holder);
      if(entity.addEffect(effect))return true;if(previous!=null)entity.addEffect(previous);return false;
    }
    if(op.startsWith("enchantment.")){
      var slot=EquipmentSlot.valueOf(str(a,"slot").toUpperCase(Locale.ROOT));ItemStack stack=entity.getItemBySlot(slot);if(stack.isEmpty())return op.equals("enchantment.list")?null:false;
      var enchantments=net.minecraft.world.item.enchantment.EnchantmentHelper.getEnchantmentsForCrafting(stack);
      if(op.equals("enchantment.list")){List<Map<String,Object>> levels=new ArrayList<>();for(var e:enchantments.entrySet())e.getKey().unwrapKey().ifPresent(k->levels.add(Map.of("id",k.location().toString(),"level",e.getIntValue())));return Map.of("itemId",BuiltInRegistries.ITEM.getKey(stack.getItem()).toString(),"levels",levels);}
      var key=net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.ENCHANTMENT,ResourceLocation.parse(str(a,"typeId")));
      var holder=server.registryAccess().registryOrThrow(net.minecraft.core.registries.Registries.ENCHANTMENT).getHolderOrThrow(key);
      int level=integer(a,"level",0);if(level<0||level>holder.value().getMaxLevel()||level>0&&(!holder.value().isSupportedItem(stack)||stack.getCount()!=1))return false;
      if(level>0&&enchantments.keySet().stream().anyMatch(existing->!existing.equals(holder)&&!net.minecraft.world.item.enchantment.Enchantment.areCompatible(existing,holder)))return false;
      net.minecraft.world.item.enchantment.EnchantmentHelper.updateEnchantments(stack,mutable->mutable.set(holder,level));entity.setItemSlot(slot,stack);if(entity instanceof ServerPlayer player)player.getInventory().setChanged();return true;
    }
    throw new IllegalArgumentException("Unknown status operation: "+op);
  }
`;
