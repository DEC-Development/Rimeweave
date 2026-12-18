import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import type { ItemDefinition } from "../../../sdk/item.mts";
import { chargeTicks, maxUseTicks, projectileProfile } from "../../compiler/items/projectiles.mts";

export function javaRangedConstructor(namespace: string, item: ItemDefinition) {
  const type = item.ranged?.kind ?? "throwable";
  const ammunition = item.ranged ? namespace + ":" + item.ranged.ammunition : "";
  const projectile = item.throwable ? namespace + ":" + item.projectile : "";
  return `super(props,"${type}","${ammunition}","${projectile}",${chargeTicks(item)},${item.use?.cooldownTicks ?? 0});`;
}

export function javaProjectileSources(c: Config, content: ContentDefinitions, neo: boolean) {
  const projectiles = content.projectiles ?? [];
  const fields: string[] = [],
    classes: string[] = [],
    create: string[] = [],
    ammo: string[] = [],
    renderers: string[] = [];
  for (const [index, definition] of projectiles.entries()) {
    const p = projectileProfile(definition),
      cls = "Projectile" + index,
      field = "PROJECTILE_" + index,
      id = c.id + ":" + p.id,
      sprite = "SPRITE_" + index;
    const createType = `EntityType.Builder.<${cls}>of(${cls}::new,MobCategory.MISC).sized(0.25f,0.25f).clientTrackingRange(8).updateInterval(2).build("${id}")`;
    fields.push(
      neo
        ? `static final Supplier<EntityType<${cls}>> ${field}=PROJECTILE_TYPES.register("${p.id}",()->${createType});`
        : `static final EntityType<${cls}> ${field}=Registry.register(BuiltInRegistries.ENTITY_TYPE,ResourceLocation.parse("${id}"),${createType});`,
    );
    fields.push(
      neo
        ? `static final Supplier<Item> ${sprite}=ITEMS.register("rw_projectile_${p.id}",()->new Item(new Item.Properties()));`
        : `static final Item ${sprite}=Registry.register(BuiltInRegistries.ITEM,ResourceLocation.parse("${c.id}:rw_projectile_${p.id}"),new Item(new Item.Properties()));`,
    );
    const type = field + (neo ? ".get()" : "");
    classes.push(`static final class ${cls} extends ThrowableItemProjectile {
      ${cls}(EntityType<? extends ${cls}> type,Level level){super(type,level);}
      ${cls}(LivingEntity owner,Level level){super(${type},owner,level);}
      @Override protected Item getDefaultItem(){return ${sprite}${neo ? ".get()" : ""};}
      @Override protected double getDefaultGravity(){return ${p.gravity}d;}
      @Override protected void onHitEntity(EntityHitResult hit){super.onHitEntity(hit);if(!level().isClientSide){if(${p.damage}>0)hit.getEntity().hurt(damageSources().thrown(this,getOwner()),${p.damage}f);ContentEvents.projectile(this,"onHitEntity",hit.getLocation(),Map.of("target",ContentEvents.entity(hit.getEntity())));}}
      @Override protected void onHitBlock(BlockHitResult hit){super.onHitBlock(hit);if(!level().isClientSide)ContentEvents.projectile(this,"onHitBlock",hit.getLocation(),Map.of("block",ContentEvents.snapshot(level(),level().getBlockState(hit.getBlockPos()),hit.getBlockPos())));}
      @Override protected void onHit(HitResult hit){super.onHit(hit);if(!level().isClientSide)discard();}
      @Override public void tick(){super.tick();if(!level().isClientSide&&tickCount>1200)discard();}
    }`);
    create.push(`case "${id}" -> new ${cls}(owner,level);`);
    renderers.push(
      `${neo ? "event.registerEntityRenderer" : "EntityRendererRegistry.register"}(ContentInit.${type},ThrownItemRenderer::new);`,
    );
  }
  for (const item of content.items)
    if (item.projectile) ammo.push(`case "${c.id}:${item.id}" -> "${c.id}:${item.projectile}";`);
  const speeds = projectiles
    .map((p) => `case "${c.id}:${p.id}" -> ${projectileProfile(p).speed}f;`)
    .join("");
  if (projectiles.length)
    classes.push(`
    static String projectileFor(ItemStack stack){return switch(BuiltInRegistries.ITEM.getKey(stack.getItem()).toString()){${ammo.join("")}default -> "";};}
    static boolean launch(Level level,Player owner,String id,float power){
      ThrowableItemProjectile projectile=switch(id){${create.join("")}default -> throw new IllegalArgumentException("Unknown projectile: "+id);};
      float speed=switch(id){${speeds}default -> 1.5f;};
      projectile.shootFromRotation(owner,owner.getXRot(),owner.getYRot(),0,speed*power,0);
      if(!level.addFreshEntity(projectile))return false;
      ContentEvents.projectile(projectile,"onLaunch",projectile.position(),Map.of());
      return true;
    }
    public static boolean launchAt(Level level,LivingEntity owner,LivingEntity target,String id){
      ThrowableItemProjectile projectile=switch(id){${create.join("")}default -> throw new IllegalArgumentException("Unknown projectile: "+id);};
      float speed=switch(id){${speeds}default -> 1.5f;};
      double x=target.getX()-owner.getX(),z=target.getZ()-owner.getZ(),y=target.getY(0.5)-projectile.getY();
      projectile.shoot(x,y+Math.sqrt(x*x+z*z)*0.1,z,speed,0);
      if(!level.addFreshEntity(projectile))return false;
      ContentEvents.projectile(projectile,"onLaunch",projectile.position(),Map.of());
      return true;
    }
    ${rangedSource}`);
  const client = `package rimeweave.mod_${c.id};
    import net.minecraft.client.renderer.entity.ThrownItemRenderer;
    ${neo ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.client.event.EntityRenderersEvent;" : "import net.fabricmc.fabric.api.client.rendering.v1.EntityRendererRegistry;"}
    public final class ProjectileClient { ${neo ? "public static void register(IEventBus bus){bus.addListener(ProjectileClient::renderers);} static void renderers(EntityRenderersEvent.RegisterRenderers event){" : "public static void register(){"}${renderers.join("")} } }`;
  return { fields, classes, client: projectiles.length ? client : undefined };
}

const rangedSource = `static class RangedItem extends Item {
  final String kind,ammoId,projectileId;final int chargeTicks,cooldown;
  RangedItem(Properties props,String kind,String ammoId,String projectileId,int chargeTicks,int cooldown){super(props);this.kind=kind;this.ammoId=ammoId;this.projectileId=projectileId;this.chargeTicks=chargeTicks;this.cooldown=cooldown;}
  boolean crossbow(){return kind.equals("crossbow");}
  boolean throwable(){return kind.equals("throwable");}
  @Override public UseAnim getUseAnimation(ItemStack stack){return crossbow()?UseAnim.CROSSBOW:UseAnim.BOW;}
  @Override public int getUseDuration(ItemStack stack,LivingEntity entity){return ${maxUseTicks};}
  ItemStack ammunition(Player player){
    Item ammo=BuiltInRegistries.ITEM.get(ResourceLocation.parse(ammoId));
    if(player.getOffhandItem().is(ammo))return player.getOffhandItem();
    for(ItemStack stack:player.getInventory().items)if(stack.is(ammo))return stack;
    return player.getAbilities().instabuild?new ItemStack(ammo):ItemStack.EMPTY;
  }
  void charge(ServerPlayer p,ItemStack stack,String hook,int ticks){ContentEvents.item(p,stack,hook,Map.of("chargedTicks",ticks,"charge",Math.min(1.0,chargeTicks==0?1.0:(double)ticks/chargeTicks)));}
  void fired(Player player,ItemStack weapon,InteractionHand hand){
    if(!throwable())ContentEvents.wear(player,weapon,1,hand==InteractionHand.MAIN_HAND?EquipmentSlot.MAINHAND:EquipmentSlot.OFFHAND,"shoot");
    if(cooldown>0)player.getCooldowns().addCooldown(this,cooldown);
    player.level().playSound(null,player.getX(),player.getY(),player.getZ(),SoundEvents.ARROW_SHOOT,net.minecraft.sounds.SoundSource.PLAYERS,1f,1f);
  }
  @Override public InteractionResultHolder<ItemStack> use(Level level,Player player,InteractionHand hand){
    ItemStack stack=player.getItemInHand(hand);
    ChargedProjectiles loaded=stack.getOrDefault(DataComponents.CHARGED_PROJECTILES,ChargedProjectiles.EMPTY);
    if(crossbow()&&!loaded.isEmpty()){
      if(!level.isClientSide && launch(level,player,projectileFor(loaded.getItems().get(0)),1f)){
        stack.remove(DataComponents.CHARGED_PROJECTILES);if(player instanceof ServerPlayer p)ContentEvents.item(p,stack,"onUse",Map.of());fired(player,stack,hand);
      }
      return InteractionResultHolder.sidedSuccess(stack,level.isClientSide);
    }
    if(!throwable()&&ammunition(player).isEmpty())return InteractionResultHolder.fail(stack);
    if(throwable()&&chargeTicks==0){
      if(!level.isClientSide&&launch(level,player,projectileId,1f)){
        if(player instanceof ServerPlayer p)ContentEvents.item(p,stack,"onUse",Map.of());if(!player.getAbilities().instabuild)stack.shrink(1);fired(player,stack,hand);
      }
      return InteractionResultHolder.sidedSuccess(stack,level.isClientSide);
    }
    player.startUsingItem(hand);
    if(player instanceof ServerPlayer p){ContentEvents.item(p,stack,"onUse",Map.of());charge(p,stack,"onChargeStart",0);}
    return InteractionResultHolder.consume(stack);
  }
  @Override public void releaseUsing(ItemStack stack,Level level,LivingEntity actor,int remaining){
    if(level.isClientSide||!(actor instanceof ServerPlayer player))return;
    int ticks=Math.max(0,getUseDuration(stack,actor)-remaining);float power=Math.min(1f,(float)ticks/chargeTicks);
    charge(player,stack,"onChargeRelease",ticks);if(power<=0)return;
    if(crossbow()&&power<1)return;
    ItemStack ammo=throwable()?stack:ammunition(player);if(ammo.isEmpty())return;
    if(crossbow()){
      stack.set(DataComponents.CHARGED_PROJECTILES,ChargedProjectiles.of(ammo.copyWithCount(1)));
      if(!player.getAbilities().instabuild)ammo.shrink(1);return;
    }
    if(launch(level,player,throwable()?projectileId:projectileFor(ammo),power)){
      if(!player.getAbilities().instabuild)ammo.shrink(1);
      fired(player,stack,player.getUsedItemHand());
    }
  }
}`;
