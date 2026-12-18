import type { ItemDefinition, ArmorSlot } from "../../../sdk/item.mts";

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
  item: ItemDefinition,
  index: number,
  neo: boolean,
) {
  const cls = "CustomItem" + index;
  const gear = item.equipment;
  const armor = gear && gear.slot !== "offhand" ? gear : undefined;
  const offhand = gear?.slot === "offhand";
  const duration = item.use?.durationTicks ?? (item.food ? 32 : 0);
  const animation = (item.use?.animation ?? (item.food ? "eat" : "none")).toUpperCase();
  const cooldown = item.use?.cooldownTicks ?? 0;
  const hooks = item.events;
  const props = [
    "new Item.Properties()",
    item.durability
      ? ".durability(" + item.durability + ")"
      : ".stacksTo(" + (item.maxStackSize ?? (gear ? 1 : 64)) + ")",
  ];
  const fields: string[] = [];
  let constructor = "super(props);",
    parent = "Item";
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
  if (offhand)
    methods.push(
      "@Override public EquipmentSlot getEquipmentSlot(){return EquipmentSlot.OFFHAND;}",
    );
  if (duration || hooks?.onUse || cooldown || gear) {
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
        ${hooks?.onUse ? 'ContentEvents.item(p,before,"onUse",Map.of());' : ""}
        ${cooldown && !duration ? "p.getCooldowns().addCooldown(this," + cooldown + ");" : ""}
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
    methods.push(`@Override public ItemStack finishUsingItem(ItemStack stack,Level level,LivingEntity actor){
      ${hooks?.onConsume || hooks?.onUseComplete ? "ItemStack before=stack.copy();" : ""}
      ItemStack result=${item.food ? "super.finishUsingItem(stack,level,actor)" : "stack"};
      if(!level.isClientSide && actor instanceof ServerPlayer p){
        ${hooks?.onUseComplete ? 'ContentEvents.item(p,before,"onUseComplete",Map.of());' : ""}
        ${hooks?.onConsume ? 'ContentEvents.item(p,before,"onConsume",Map.of());' : ""}
        ${cooldown ? "p.getCooldowns().addCooldown(this," + cooldown + ");" : ""}
      }
      return result;
    }`);
  }
  if (hooks?.onUseOnBlock)
    methods.push(`@Override public InteractionResult useOn(UseOnContext ctx){
    Level level=ctx.getLevel();BlockPos pos=ctx.getClickedPos();
    if(!level.isClientSide && ctx.getPlayer() instanceof ServerPlayer p)ContentEvents.item(p,ctx.getItemInHand(),"onUseOnBlock",Map.of("block",ContentEvents.snapshot(level,level.getBlockState(pos),pos)));
    return InteractionResult.sidedSuccess(level.isClientSide);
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
  return {
    fields,
    value: "new " + cls + "(" + props.join("") + ")",
    source: `static final class ${cls} extends ${parent}${offhand ? " implements Equipable" : ""} {
      ${cls}(Properties props){${constructor}}
      ${methods.join("\n")}
    }`,
  };
}
