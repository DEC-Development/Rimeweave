import type { ItemPlan } from "../../../../sdk/content-plan.mts";
import {
  toolProfile,
  maxDurability,
  repairIngredients,
} from "../../../compiler/tools/tool-profile.mts";
import { javaRangedConstructor } from "./projectile-source.mts";
import type { ArmorSlot } from "../../../../sdk/item.mts";

const armorTypes: Record<ArmorSlot, string> = {
  head: "HELMET",
  chest: "CHESTPLATE",
  legs: "LEGGINGS",
  feet: "BOOTS",
};
const floats = (n: number) => String(n) + "f";

/** Native 1.21.1 food, equipment, use and combat behavior for one registered item. */
export function javaItemSource(
  namespace: string,
  item: ItemPlan,
  index: number,
  neo: boolean,
  runtime = false,
  forge = false,
  remainderIndex?: number,
) {
  const cls = "CustomItem" + index;
  const tool = toolProfile(item),
    durability = maxDurability(item),
    repair = repairIngredients(item);
  const gear = item.equipment;
  const armor = gear && gear.slot !== "offhand" ? gear : undefined;
  const offhand = gear?.slot === "offhand";
  const duration = item.use?.durationTicks ?? (item.food ? 32 : 0);
  const animation = (item.use?.animation ?? (item.food ? "eat" : "none")).toUpperCase();
  const cooldown = item.use?.cooldownTicks ?? 0;
  const grants=item.food?.effects??[];
  const hooks = runtime&&grants.length?{...item.events,onConsume:true}:item.events;
  const props = [
    "new Item.Properties()",
    item.glint===undefined?"":".component(DataComponents.ENCHANTMENT_GLINT_OVERRIDE,"+Boolean(item.glint)+")",
    durability
      ? ".durability(" + durability + ")"
      : ".stacksTo(" + (item.maxStackSize ?? (gear || tool ? 1 : 64)) + ")",
  ];
  if (remainderIndex !== undefined)
    props.push(`.craftRemainder(ITEM_${remainderIndex}${neo ? ".get()" : ""})`);
  const fields: string[] = [];
  let constructor = "super(props);",
    parent = "Item";
  if (tool) {
    // TieredItem 构造时会强制填入材料耐久。原生不可破坏组件同时阻止攻击和挖掘磨损。
    if (item.tool?.unbreakable)
      props.push(".component(DataComponents.UNBREAKABLE,new net.minecraft.world.item.component.Unbreakable(false))");
    const parents = {
      pickaxe: "PickaxeItem",
      axe: "AxeItem",
      shovel: "ShovelItem",
      hoe: "HoeItem",
      sword: "SwordItem",
    };
    parent = parents[tool.kind];
    const material = "TIER_" + index;
    const base = "Tiers." + tool.tier.toUpperCase();
    const ingredient = repair.length
      ? "Ingredient.of(" +
        repair
          .map((id) => 'BuiltInRegistries.ITEM.get(ResourceLocation.parse("' + id + '"))')
          .join(",") +
        ")"
      : "Ingredient.EMPTY";
    fields.push(`static final Tier ${material}=new Tier(){
      public int getUses(){return ${tool.durability};}
      public float getSpeed(){return ${floats(tool.miningSpeed)};}
      public float getAttackDamageBonus(){return 0f;}
      public TagKey<Block> getIncorrectBlocksForDrops(){return ${base}.getIncorrectBlocksForDrops();}
      public int getEnchantmentValue(){return ${tool.enchantability};}
      public Ingredient getRepairIngredient(){return ${ingredient};}
    };`);
    constructor = "super(" + material + ",props);";
    const attr = tool.kind === "sword" ? "SwordItem" : "DiggerItem";
    const damage =
      tool.kind === "sword" ? String(tool.attackDamage - 1) : floats(tool.attackDamage - 1);
    props.push(
      ".attributes(" +
        attr +
        ".createAttributes(" +
        material +
        "," +
        damage +
        "," +
        floats(tool.attackSpeed - 4) +
        "))",
    );
  }
  if(item.ranged||item.throwable){parent=item.ranged?.kind==="crossbow"?"RangedCrossbowItem":"RangedItem";constructor=javaRangedConstructor(namespace,item);}
  if (armor) {
    parent = "ArmorItem";
    const type = "ArmorItem.Type." + armorTypes[armor.slot];
    const material = "ARMOR_" + index;
    const key = namespace + ":" + item.id;
    const defense = [...Object.values(armorTypes), "BODY"]
      .map(
        (value) =>
          "ArmorItem.Type." +
          value +
          "," +
          ("ArmorItem.Type." + value === type ? armor.protection : 0),
      )
      .join(",");
    const value =
      "new ArmorMaterial(Map.of(" +
      defense +
      ")," +
      (armor.enchantability ?? 0) +
      ',SoundEvents.ARMOR_EQUIP_GENERIC,()->Ingredient.EMPTY,List.of(new ArmorMaterial.Layer(ResourceLocation.parse("' +
      key +
      '"))),' +
      floats(armor.toughness ?? 0) +
      "," +
      floats(armor.knockbackResistance ?? 0) +
      ")";
    fields.push(
      neo
        ? "static final DeferredHolder<ArmorMaterial,ArmorMaterial> " +
            material +
            '=ARMORS.register("' +
            item.id +
            '",()->' +
            value +
            ");"
        : "static final Holder<ArmorMaterial> " +
            material +
            '=Registry.registerForHolder(BuiltInRegistries.ARMOR_MATERIAL,ResourceLocation.parse("' +
            key +
            '"),' +
            value +
            ");",
    );
    constructor = "super(" + material + "," + type + ",props);";
  }
  if (item.food) {
    const food = item.food;
    const converted = food.convertsTo
      ? 'Optional.of(new ItemStack(BuiltInRegistries.ITEM.get(ResourceLocation.parse("' +
        food.convertsTo +
        '"))))'
      : "Optional.empty()";
    props.push(
      ".food(new FoodProperties(" +
        food.nutrition +
        "," +
        floats(food.nutrition * (food.saturationModifier ?? 0.6) * 2) +
        "," +
        (food.alwaysEdible ?? false) +
        "," +
        floats(duration / 20) +
        "," +
        converted +
        ",List.of()))",
    );
  }
  const methods: string[] = [];
  if (forge && armor?.geometry)
    methods.push(`@Override public void initializeClient(java.util.function.Consumer<net.minecraftforge.client.extensions.common.IClientItemExtensions> consumer){consumer.accept(ContentArmorClient.extension${index}());}`);
  if (offhand)
    methods.push(
      "@Override public EquipmentSlot getEquipmentSlot(){return EquipmentSlot.OFFHAND;}",
    );
  if (!item.ranged && !item.throwable && (duration || hooks?.onUse || cooldown || gear)) {
    const use =
      armor || item.food
        ? "super.use(level,player,hand)"
        : offhand
          ? "swapWithEquipmentSlot(this,level,player,hand)"
          : duration
            ? "InteractionResultHolder.consume(stack)"
            : "InteractionResultHolder.sidedSuccess(stack,level.isClientSide)";
    methods.push(`@Override public InteractionResultHolder<ItemStack> use(Level level,Player player,InteractionHand hand){
      ItemStack stack=player.getItemInHand(hand);
      ${hooks?.onUse ? "ItemStack before=stack.copy();" : ""}
      ${duration && !item.food ? "player.startUsingItem(hand);" : ""}
      InteractionResultHolder<ItemStack> result=${use};
      if(!level.isClientSide && player instanceof ServerPlayer p && result.getResult().consumesAction()){
        ${hooks?.onUse ? 'ContentEvents.item(p,before,"onUse",Map.of("hand",hand==InteractionHand.OFF_HAND?"offhand":"mainhand"));' : ""}
        ${cooldown && !duration ? "applyCooldown(p,this," + cooldown + ");" : ""}
      }
      return result;
    }`);
  }
  if (duration) {
    methods.push(
      `@Override public int getUseDuration(ItemStack stack,LivingEntity entity){return ${duration};}`,
    );
    methods.push(
      `@Override public UseAnim getUseAnimation(ItemStack stack){return UseAnim.${animation};}`,
    );
    if (item.use?.repeatTicks && hooks?.onUse) {
      methods.push(`@Override public void onUseTick(Level level,LivingEntity actor,ItemStack stack,int remaining){
        int elapsed=${duration}-remaining;
        if(actor instanceof ServerPlayer p && p.isAlive() && elapsed>0 && elapsed%${item.use.repeatTicks}==0){
          ContentEvents.item(p,stack,"onUse",Map.of("hand",p.getUsedItemHand()==InteractionHand.OFF_HAND?"offhand":"mainhand"));
        }
      }`);
      // Repeated durability syncs must not lower and re-equip the item while casting.
      if (!neo && !forge)
        methods.push(`@Override public boolean allowComponentsUpdateAnimation(Player player,InteractionHand hand,ItemStack oldStack,ItemStack newStack){
          return !player.isUsingItem() || player.getUsedItemHand()!=hand;
        }`);
    }
    methods.push(`@Override public ItemStack finishUsingItem(ItemStack stack,Level level,LivingEntity actor){
      ${hooks?.onConsume || hooks?.onUseComplete ? "ItemStack before=stack.copy();" : ""}
      ItemStack result=${item.food ? "super.finishUsingItem(stack,level,actor)" : "stack"};
      if(!level.isClientSide && actor instanceof ServerPlayer p){
        ${!runtime?grants.map(grant=>{
          const policy=grant.effect.stacking??"refresh",max=grant.effect.maxStacks??1;
          const stacks=policy==="stack"?`Math.min(${max},old.getAmplifier()+1+stacks)`:"Math.max(old.getAmplifier()+1,stacks)";
          const time=policy==="extend"?"Math.min(20000000,old.getDuration()+ticks)":"Math.max(old.getDuration(),ticks)";
          return `if(p.getRandom().nextDouble()<${grant.chance??1}d){
            var type=BuiltInRegistries.MOB_EFFECT.getHolder(ResourceLocation.parse("${namespace}:${grant.effect.id}")).orElseThrow();
            var old=p.getEffect(type);int ticks=${grant.durationTicks??grant.effect.durationTicks},stacks=${grant.stacks??1};
            ${policy!=="replace"?`if(old!=null){stacks=${stacks};ticks=${time};}`:""}
            var next=new net.minecraft.world.effect.MobEffectInstance(type,ticks,stacks-1);
            if(p.canBeAffected(next)){if(old!=null)p.removeEffect(type);p.addEffect(next);}
          }`;
        }).join("\n"):""}
        ${hooks?.onUseComplete ? 'ContentEvents.item(p,before,"onUseComplete",Map.of());' : ""}
        ${hooks?.onConsume ? 'ContentEvents.item(p,before,"onConsume",Map.of());' : ""}
        ${cooldown ? "applyCooldown(p,this," + cooldown + ");" : ""}
      }
      return result;
    }`);
  }
  if (hooks?.onUseOnBlock)
    methods.push(`@Override public InteractionResult useOn(UseOnContext ctx){
    Level level=ctx.getLevel();BlockPos pos=ctx.getClickedPos();
    if(!level.isClientSide && ctx.getPlayer() instanceof ServerPlayer p)ContentEvents.item(p,ctx.getItemInHand(),"onUseOnBlock",Map.of("hand",ctx.getHand()==InteractionHand.OFF_HAND?"offhand":"mainhand","block",ContentEvents.snapshot(level,level.getBlockState(pos),pos)));
    return ${tool || item.ranged || item.throwable ? "super.useOn(ctx)" : "InteractionResult.sidedSuccess(level.isClientSide)"};
  }`);
  if (hooks?.onHitEntity)
    methods.push(`@Override public boolean hurtEnemy(ItemStack stack,LivingEntity enemy,LivingEntity attacker){
    if(attacker instanceof ServerPlayer p)ContentEvents.item(p,stack,"onHitEntity",Map.of("target",Map.of("id",enemy.getUUID().toString(),"typeId",BuiltInRegistries.ENTITY_TYPE.getKey(enemy.getType()).toString())));
    return super.hurtEnemy(stack,enemy,attacker);
  }`);
  if (hooks?.onMineBlock)
    methods.push(`@Override public boolean mineBlock(ItemStack stack,Level level,BlockState state,BlockPos pos,LivingEntity actor){
    if(actor instanceof ServerPlayer p)ContentEvents.item(p,stack,"onMineBlock",Map.of("block",ContentEvents.snapshot(level,state,pos)));
    return super.mineBlock(stack,level,state,pos,actor);
  }`);
  if (tool) {
    // Native post-attack hook runs after a successful hit, separately from hurtEnemy.
    methods.push(`@Override public void postHurtEnemy(ItemStack stack,LivingEntity enemy,LivingEntity attacker){
      ContentEvents.wear(attacker,stack,${tool.onHit},EquipmentSlot.MAINHAND,"attack");
    }`);
    // Replace vanilla fixed damagePerBlock, preserving the actual native harvesting checks.
    const mineIndex = methods.findIndex((method) => method.includes("boolean mineBlock("));
    const mine = `@Override public boolean mineBlock(ItemStack stack,Level level,BlockState state,BlockPos pos,LivingEntity actor){
      if(!level.isClientSide){
        ${hooks?.onMineBlock ? 'if(actor instanceof ServerPlayer p)ContentEvents.item(p,stack,"onMineBlock",Map.of("block",ContentEvents.snapshot(level,state,pos)));' : ""}
        ContentEvents.wear(actor,stack,${tool.onMine},EquipmentSlot.MAINHAND,"mine");
      }
      return true;
    }`;
    if (mineIndex >= 0) methods[mineIndex] = mine;
    else methods.push(mine);
    if (tool.kind === "sword" || item.tool?.effectiveAgainst)
      methods.push(`@Override public float getDestroySpeed(ItemStack stack,BlockState state){
      ${Object.entries(tool.effectiveAgainst).map(([block, speed]) =>
        'if (BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString().equals(' + JSON.stringify(block) + ')) return ' + floats(speed) + ';'
      ).join("\n")}
      return ${tool.kind==="sword"?"state.is(Blocks.COBWEB)||state.is(BlockTags.SWORD_EFFICIENT)?"+floats(tool.miningSpeed)+":":""}super.getDestroySpeed(stack,state);
    }`);
  } else if (item.repair) {
    // Native anvil asks the item for valid repair ingredients. Compare registry ids lazily.
    methods.push(`@Override public boolean isValidRepairItem(ItemStack damaged,ItemStack ingredient){
      return ${repair.length ? "Set.of(" + repair.map((id) => JSON.stringify(id)).join(",") + ").contains(BuiltInRegistries.ITEM.getKey(ingredient.getItem()).toString())" : "false"};
    }`);
  }

  return {
    fields,
    value: "new " + cls + "(" + props.join("") + ")",
    source: `static final class ${cls} extends ${parent}${offhand ? " implements Equipable" : ""} {
      ${cls}(Properties props){${constructor}}
      ${neo&&item.fuelTicks?`public int getBurnTime(ItemStack stack,RecipeType<?> type){return ${Number(item.fuelTicks)};}`:""}
      ${methods.join("\n")}
    }`,
  };
}
