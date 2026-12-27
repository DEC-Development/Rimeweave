import { join } from "node:path";
import { loadItemGeometry, modelMotion } from "../../../compiler/models/item-geometry.mts";
import { javaFloats, javaRotation } from "../entities/entity-animation.mts";
import { explosionSource } from "./explosion.mts";
import type { ItemPlan } from "../../../../sdk/content-plan.mts";
import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";

import {
  ammunitionIds,
  ammunitionIdentifier,
  chargeTicks,
  maxUseTicks,
  projectileDamageStages,
  projectileProfile,
} from "../../../compiler/items/projectiles.mts";

export function javaRangedConstructor(namespace: string, item: ItemPlan) {
  const type = item.ranged?.kind ?? "throwable";
  const ammunition = item.ranged
    ? ammunitionIds(item).map((id) => ammunitionIdentifier(namespace, id))
    : [];
  const projectile = item.throwable ? namespace + ":" + item.projectile : "";
  return `super(props,"${type}",List.of(${ammunition.map((id) => JSON.stringify(id)).join(",")}),"${projectile}",${chargeTicks(item)},${item.use?.cooldownTicks ?? 0},${item.ranged?.enchantability ?? 0});`;
}

// Each projectile renderer samples its own age. Models with the same mesh share baked parts and tracks.
function projectileMotion(c: Config, path: `models/${string}.geo.json`, index: number) {
  const geometry = loadItemGeometry(c, {geometry: path});
  const motion = modelMotion(join(c.root, "assets", path.slice(0, -".geo.json".length)), geometry.bones.map(b => b.name));
  if (!motion?.tracks) return;
  const {texture_width: w, texture_height: h} = geometry.description;
  const parts: string[] = [];
  for (const bone of geometry.bones) {
    if (!bone.cubes?.length) continue;
    const [x,y,z] = bone.pivot ?? [0,0,0];
    const cubes = bone.cubes.map(cube => {
      if (!Array.isArray(cube.uv) || cube.rotation?.some(Boolean) || bone.rotation?.some(Boolean))
        throw Error("Animated projectiles require box UVs and unrotated cuboids: " + path);
      const origin = [cube.origin[0]-x, y-cube.origin[1]-cube.size[1], cube.origin[2]-z];
      return `.texOffs(${cube.uv.join(",")}).addBox(${javaFloats([...origin,...cube.size])},new CubeDeformation(${cube.inflate ?? 0}f))`;
    });
    const frames = motion.tracks.get(bone.name) ?? [];
    const keys = frames.map(([time,angle]) => javaFloats([time,...javaRotation(angle)]));
    parts.push(`new MovingPart(CubeListBuilder.create()${cubes.join("")},${w},${h},${javaFloats([x,-y,z])},new float[]{${keys.join(",")}})`);
  }
  return `private static final FlightModel FLIGHT_${index}=new FlightModel(${motion.duration}f,new MovingPart[]{${parts.join(",")}});`;
}

export function javaProjectileSources(c: Config, content: ContentDefinitions, neo: boolean) {
  const projectiles = content.projectiles ?? [];
  const motions = new Map<string, string | undefined>();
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
    const createType = `EntityType.Builder.<${cls}>of(${cls}::new,MobCategory.MISC).sized(0.25f,0.25f).clientTrackingRange(8).updateInterval(2).build(${neo ? JSON.stringify(id) : ""})`;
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
    const damageStages = projectileDamageStages(p);
    const effect = p.hitEffect;
    const xp = p.impactExperience;
    const valid = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 32767;
    if (effect && (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(effect.id) ||
        !valid(effect.amplifier) || effect.duration.length !== 3 || !effect.duration.every(valid)))
      throw Error("Invalid projectile effect: " + id);
    if (xp && (xp.length !== 2 || !xp.every(valid) || xp[0] > xp[1]))
      throw Error("Invalid projectile experience: " + id);
    const applyEffect = effect ? `
      if(hit.getEntity() instanceof LivingEntity victim){
        int duration=switch(level().getDifficulty()){
          case EASY, PEACEFUL -> ${effect.duration[0]};
          case NORMAL -> ${effect.duration[1]};
          case HARD -> ${effect.duration[2]};
        };
        if(duration>0)BuiltInRegistries.MOB_EFFECT.getHolder(ResourceLocation.parse("${effect.id}"))
          .ifPresent(type->victim.addEffect(new net.minecraft.world.effect.MobEffectInstance(type,duration,${effect.amplifier}),getOwner()));
      }` : "";
    const ignite = p.igniteBlocks ? `
      var pos=hit.getBlockPos().relative(hit.getDirection());
      if(${p.respectMobGriefing ? "level().getGameRules().getBoolean(net.minecraft.world.level.GameRules.RULE_MOBGRIEFING)&&" : ""}
        level().isEmptyBlock(pos)&&BaseFireBlock.canBePlacedAt(level(),pos,hit.getDirection()))
          level().setBlockAndUpdate(pos,BaseFireBlock.getState(level(),pos));` : "";
    const experience = xp ? `net.minecraft.world.entity.ExperienceOrb.award((net.minecraft.server.level.ServerLevel)level(),hit.getLocation(),${xp[0]}+random.nextInt(${xp[1]-xp[0]+1}));` : "";
    const max = p.damageMax;
    if (max !== undefined && (!Number.isSafeInteger(max) || max < p.damage || max > 32767 || !Number.isInteger(p.damage)))
      throw Error("Invalid projectile damage range: " + p.id);
    const damage = max !== undefined
      ? p.damage + " + random.nextInt(" + (max - p.damage + 1) + ")"
      : p.damageGrowth
      ? `DAMAGE_STAGES[Math.min(DAMAGE_STAGES.length-1,tickCount/${p.damageGrowth.intervalTicks ?? 1})]`
      : String(p.damage) + "f";
    const trail = p.trailParticle;
    if (trail && !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(trail))
      throw Error("Invalid projectile trail particle: " + id);
    const emitTrail = trail ? `
        if(level().isClientSide&&!isRemoved()&&BuiltInRegistries.PARTICLE_TYPE.get(ResourceLocation.parse("${trail}")) instanceof ParticleEffectType effect){
          level().addParticle(new ParticleEffectType.Options(effect,Map.of()),getX(),getY(),getZ(),0,0,0);
        }` : "";
    classes.push(`static final class ${cls} extends ThrowableItemProjectile {
      ${p.damageGrowth ? `private static final int[] DAMAGE_STAGES={${damageStages.join(",")}};` : ""}
      ${cls}(EntityType<? extends ${cls}> type,Level level){super(type,level);}
      ${cls}(LivingEntity owner,Level level){super(${type},owner,level);}
      @Override protected Item getDefaultItem(){return ${sprite}${neo ? ".get()" : ""};}
      @Override protected double getDefaultGravity(){return ${p.gravity}d;}
      @Override protected void onHitEntity(EntityHitResult hit){super.onHitEntity(hit);if(!level().isClientSide){float damage=${damage};if(damage>0&&hit.getEntity().hurt(damageSources().thrown(this,getOwner()),damage)){${p.igniteTicks ? `hit.getEntity().igniteForTicks(${p.igniteTicks});` : ""}}${applyEffect}ContentEvents.projectile(this,"onHitEntity",hit.getLocation(),Map.of("target",ContentEvents.entity(hit.getEntity())));}}
      @Override protected void onHitBlock(BlockHitResult hit){super.onHitBlock(hit);if(!level().isClientSide){${ignite}ContentEvents.projectile(this,"onHitBlock",hit.getLocation(),Map.of("block",ContentEvents.snapshot(level(),level().getBlockState(hit.getBlockPos()),hit.getBlockPos())));}}
      @Override protected void onHit(HitResult hit){super.onHit(hit);if(!level().isClientSide){${experience}${p.impactExplosion ? "setPos(hit.getLocation());" : ""}${explosionSource(p.impactExplosion)}discard();}}
      @Override public void tick(){
        super.tick();
        ${p.inertia!==undefined||p.liquidInertia!==undefined?`// Undo ThrowableProjectile drag, preserving the separate gravity step.
        double drag=isInWater()?0.8f:0.99f;
        double inertia=isInWater()?${p.liquidInertia??0.8}d:${p.inertia??0.99}d;
        double gravity=isNoGravity()?0:getDefaultGravity();
        setDeltaMovement(getDeltaMovement().add(0,gravity,0).scale(inertia/drag).subtract(0,gravity,0));`:""}${emitTrail}
        if(!level().isClientSide&&!isRemoved()&&tickCount>=${p.lifetimeTicks??1201}){${explosionSource(p.expiryExplosion)}discard();}
      }
    }`);
    create.push(`case "${id}" -> new ${cls}(owner,level);`);
    const scale = p.model?.scale;
    if (scale !== undefined && (!Number.isFinite(scale) || scale <= 0))
      throw Error("Invalid projectile model scale: " + id);
    let renderer = "ThrownItemRenderer::new";
    if (p.model) {
      const path = p.model.geometry;
      if (!motions.has(path)) motions.set(path,projectileMotion(c,path,motions.size));
      const motion = motions.get(path);
      if (motion) {
        const texture = c.id + ":" + p.texture.replace(/\.png$/, "") + ".png";
        renderer = `ctx->new ModelRenderer(ctx,${scale}f,ResourceLocation.parse(${JSON.stringify(texture)}),FLIGHT_${[...motions.keys()].indexOf(path)})`;
      }
    }
    renderers.push(
      `${neo ? "event.registerEntityRenderer" : "EntityRendererRegistry.register"}(ContentInit.${type},${renderer});`,
    );
  }
  for (const item of content.items)
    if (item.projectile) ammo.push(`case "${c.id}:${item.id}" -> "${c.id}:${item.projectile}";`);
  const speeds = projectiles
    .map((p) => `case "${c.id}:${p.id}" -> ${projectileProfile(p).speed}f;`)
    .join("");
  if (projectiles.length || content.items.some((i) => i.ranged || i.throwable))
    classes.push(`
    static String projectileFor(ItemStack stack){return switch(BuiltInRegistries.ITEM.getKey(stack.getItem()).toString()){case "minecraft:arrow" -> "minecraft:arrow";${ammo.join("")}default -> "";};}
    static Projectile makeProjectile(Level level,LivingEntity owner,String id,ItemStack ammunition,ItemStack weapon){
      return switch(id){
        case "minecraft:arrow" -> ((ArrowItem)Items.ARROW).createArrow(level,ammunition.isEmpty()?new ItemStack(Items.ARROW):ammunition.copyWithCount(1),owner,weapon);
        ${create.join("")}default -> throw new IllegalArgumentException("Unknown projectile: "+id);
      };
    }
    static boolean launch(Level level,Player owner,String id,float power,ItemStack ammunition,ItemStack weapon,boolean crossbow){
      Projectile projectile=makeProjectile(level,owner,id,ammunition,weapon);
      if(owner.getAbilities().instabuild&&projectile instanceof AbstractArrow arrow)arrow.pickup=AbstractArrow.Pickup.CREATIVE_ONLY;
      float speed=switch(id){case "minecraft:arrow" -> crossbow?3.15f:3f;${speeds}default -> 1.5f;};
      projectile.shootFromRotation(owner,owner.getXRot(),owner.getYRot(),0,speed*power,0);
      if(!level.addFreshEntity(projectile))return false;
      ContentEvents.projectile(projectile,"onLaunch",projectile.position(),Map.of());
      return true;
    }
    public static boolean launchAt(Level level,LivingEntity owner,LivingEntity target,String id){
      Projectile projectile=makeProjectile(level,owner,id,ItemStack.EMPTY,ItemStack.EMPTY);
      float speed=switch(id){${speeds}default -> 1.5f;};
      double x=target.getX()-owner.getX(),z=target.getZ()-owner.getZ(),y=target.getY(0.5)-projectile.getY();
      projectile.shoot(x,y+Math.sqrt(x*x+z*z)*0.1,z,speed,0);
      if(!level.addFreshEntity(projectile))return false;
      ContentEvents.projectile(projectile,"onLaunch",projectile.position(),Map.of());
      return true;
    }
    ${rangedSource}`);
  const animated = content.items.filter((i) => i.ranged?.appearance);
  const propertyRegistrations = animated
    .map((i) => `registerFrames("${c.id}:${i.id}",${chargeTicks(i)});`)
    .join("");
  const modelRenderer = [...motions.values()].some(Boolean) ? `
      private record FlightModel(float duration,MovingPart[] parts) {}
      private static final class MovingPart {
        final ModelPart part;
        final float[] keys;
        MovingPart(CubeListBuilder cubes,int width,int height,float x,float y,float z,float[] keys){
          MeshDefinition mesh=new MeshDefinition();
          mesh.getRoot().addOrReplaceChild("part",cubes,PartPose.offset(x,y,z));
          part=LayerDefinition.create(mesh,width,height).bakeRoot().getChild("part");
          this.keys=keys;
        }
        void draw(float t,PoseStack poses,VertexConsumer vertices,int light){
          if(keys.length>0){
            int a=0;
            while(a+4<keys.length && keys[a+4]<=t)a+=4;
            int b=Math.min(a+4,keys.length-4);
            float u=a==b?0:Math.max(0,(t-keys[a])/(keys[b]-keys[a]));
            part.setRotation(Mth.lerp(u,keys[a+1],keys[b+1]),Mth.lerp(u,keys[a+2],keys[b+2]),Mth.lerp(u,keys[a+3],keys[b+3]));
          }
          part.render(poses,vertices,light,OverlayTexture.NO_OVERLAY);
        }
      }
      ${[...motions.values()].join("\n")}
      private static final class ModelRenderer extends EntityRenderer<ThrowableItemProjectile> {
        private final ResourceLocation texture;
        private final FlightModel model;
        private final float scale;
        ModelRenderer(EntityRendererProvider.Context context,float scale,ResourceLocation texture,FlightModel model){
          super(context);
          this.texture=texture;
          this.model=model;
          this.scale=scale;
        }
        @Override public void render(ThrowableItemProjectile projectile,float yaw,float partialTick,PoseStack poses,MultiBufferSource buffers,int light){
          poses.pushPose();
          poses.scale(-scale,-scale,scale);
          float t=((projectile.tickCount+partialTick)/20f)%model.duration();
          var vertices=buffers.getBuffer(RenderType.entityTranslucent(texture));
          for(MovingPart part:model.parts())part.draw(t,poses,vertices,light);
          poses.popPose();
          super.render(projectile,yaw,partialTick,poses,buffers,light);
        }
        @Override public ResourceLocation getTextureLocation(ThrowableItemProjectile projectile){return texture;}
      }` : "";
  const client = `package rimeweave.mod_${c.id};
    import net.minecraft.client.renderer.entity.ThrownItemRenderer;
    ${modelRenderer ? `import com.mojang.blaze3d.vertex.*;
    import net.minecraft.client.model.geom.*;
    import net.minecraft.client.model.geom.builders.*;
    import net.minecraft.client.renderer.MultiBufferSource;
    import net.minecraft.client.renderer.RenderType;
    import net.minecraft.client.renderer.entity.EntityRenderer;
    import net.minecraft.client.renderer.entity.EntityRendererProvider;
    import net.minecraft.client.renderer.texture.OverlayTexture;
    import net.minecraft.world.entity.projectile.ThrowableItemProjectile;
    import net.minecraft.util.Mth;` : ""}
    import net.minecraft.client.renderer.item.ItemProperties;import net.minecraft.client.renderer.item.ItemPropertyFunction;
    import net.minecraft.core.registries.BuiltInRegistries;import net.minecraft.resources.ResourceLocation;import net.minecraft.world.item.Item;import net.minecraft.world.item.CrossbowItem;
    ${neo ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.client.event.EntityRenderersEvent;" : "import net.fabricmc.fabric.api.client.rendering.v1.EntityRendererRegistry;"}
    public final class ProjectileClient {
      ${modelRenderer}
      ${neo ? "public static void register(IEventBus bus){bus.addListener(ProjectileClient::renderers);bus.addListener(ProjectileClient::setup);} static void setup(net.neoforged.fml.event.lifecycle.FMLClientSetupEvent event){event.enqueueWork(()->{" + propertyRegistrations + "});} static void renderers(EntityRenderersEvent.RegisterRenderers event){" : "public static void register(){" + propertyRegistrations}${renderers.join("")} }
      static void registerFrames(String id,int ticks){
        Item item=BuiltInRegistries.ITEM.get(ResourceLocation.parse(id));
        ${neo ? "ItemProperties.register" : "net.fabricmc.fabric.api.object.builder.v1.client.model.FabricModelPredicateProviderRegistry.register"}(item,ResourceLocation.parse("${c.id}:pull"),(stack,level,entity,seed)->entity!=null&&entity.getUseItem()==stack&&!CrossbowItem.isCharged(stack)?Math.min(1f,(float)(stack.getUseDuration(entity)-entity.getUseItemRemainingTicks())/Math.max(1,item instanceof CrossbowItem?(int)(net.minecraft.world.item.enchantment.EnchantmentHelper.modifyCrossbowChargingTime(stack,entity,ticks/20f)*20f):ticks)):0f);
        ${neo ? "ItemProperties.register" : "net.fabricmc.fabric.api.object.builder.v1.client.model.FabricModelPredicateProviderRegistry.register"}(item,ResourceLocation.parse("${c.id}:pulling"),(stack,level,entity,seed)->entity!=null&&entity.isUsingItem()&&entity.getUseItem()==stack&&!CrossbowItem.isCharged(stack)?1f:0f);
        ${neo ? "ItemProperties.register" : "net.fabricmc.fabric.api.object.builder.v1.client.model.FabricModelPredicateProviderRegistry.register"}(item,ResourceLocation.parse("${c.id}:loaded"),(stack,level,entity,seed)->CrossbowItem.isCharged(stack)?1f:0f);
      }
    }`;
  return { fields, classes, client: projectiles.length || animated.length ? client : undefined };
}

const rangedSource = `static class RangedItem extends Item {
  final RangedBehavior behavior;
  RangedItem(Properties props,String kind,List<String> ammoIds,String projectileId,int chargeTicks,int cooldown,int enchantability){super(props);behavior=new RangedBehavior(kind,ammoIds,projectileId,chargeTicks,cooldown,enchantability);}
  @Override public int getEnchantmentValue(){return behavior.enchantability;}
  @Override public UseAnim getUseAnimation(ItemStack stack){return UseAnim.BOW;}
  @Override public int getUseDuration(ItemStack stack,LivingEntity entity){return ${maxUseTicks};}
  @Override public InteractionResultHolder<ItemStack> use(Level level,Player player,InteractionHand hand){return behavior.use(level,player,hand);}
  @Override public void releaseUsing(ItemStack stack,Level level,LivingEntity actor,int remaining){behavior.releaseUsing(stack,level,actor,remaining);}
}
static class RangedCrossbowItem extends CrossbowItem {
  final RangedBehavior behavior;
  RangedCrossbowItem(Properties props,String kind,List<String> ammoIds,String projectileId,int chargeTicks,int cooldown,int enchantability){super(props);behavior=new RangedBehavior(kind,ammoIds,projectileId,chargeTicks,cooldown,enchantability);}
  @Override public int getEnchantmentValue(){return behavior.enchantability;}
  @Override public int getUseDuration(ItemStack stack,LivingEntity entity){return ${maxUseTicks};}
  @Override public java.util.function.Predicate<ItemStack> getAllSupportedProjectiles(){return behavior::accepts;}
  @Override public java.util.function.Predicate<ItemStack> getSupportedHeldProjectiles(){return behavior::accepts;}
  @Override public InteractionResultHolder<ItemStack> use(Level level,Player player,InteractionHand hand){return behavior.use(level,player,hand);}
  @Override public void releaseUsing(ItemStack stack,Level level,LivingEntity actor,int remaining){behavior.releaseUsing(stack,level,actor,remaining);}
  @Override public void onUseTick(Level level,LivingEntity actor,ItemStack stack,int remaining){}
}
static final class RangedBehavior {
  final String kind,projectileId;final List<String> ammoIds;final int chargeTicks,cooldown,enchantability;
  RangedBehavior(String kind,List<String> ammoIds,String projectileId,int chargeTicks,int cooldown,int enchantability){this.kind=kind;this.ammoIds=ammoIds;this.projectileId=projectileId;this.chargeTicks=chargeTicks;this.cooldown=cooldown;this.enchantability=enchantability;}
  boolean crossbow(){return kind.equals("crossbow");}
  boolean throwable(){return kind.equals("throwable");}
  boolean accepts(ItemStack stack){return ammoIds.contains(BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());}
  int required(ItemStack stack,LivingEntity entity){return crossbow()?Math.max(1,(int)(net.minecraft.world.item.enchantment.EnchantmentHelper.modifyCrossbowChargingTime(stack,entity,chargeTicks/20f)*20f)):chargeTicks;}
  ItemStack ammunition(Player player){
    if(accepts(player.getOffhandItem()))return player.getOffhandItem();
    for(String id:ammoIds){
      Item ammo=BuiltInRegistries.ITEM.get(ResourceLocation.parse(id));
      for(ItemStack stack:player.getInventory().items)if(stack.is(ammo))return stack;
    }
    return player.getAbilities().instabuild&&!ammoIds.isEmpty()?new ItemStack(BuiltInRegistries.ITEM.get(ResourceLocation.parse(ammoIds.get(0)))):ItemStack.EMPTY;
  }
  void charge(ServerPlayer p,ItemStack stack,String hook,int ticks){int required=required(stack,p);ContentEvents.item(p,stack,hook,Map.of("chargedTicks",ticks,"charge",Math.min(1.0,required==0?1.0:(double)ticks/required)));}
  void fired(Player player,ItemStack weapon,InteractionHand hand){
    Item firedItem=weapon.getItem();
    if(!throwable())ContentEvents.wear(player,weapon,1,hand==InteractionHand.MAIN_HAND?EquipmentSlot.MAINHAND:EquipmentSlot.OFFHAND,"shoot");
    if(cooldown>0)applyCooldown(player,firedItem,cooldown);
    player.level().playSound(null,player.getX(),player.getY(),player.getZ(),crossbow()?SoundEvents.CROSSBOW_SHOOT:SoundEvents.ARROW_SHOOT,net.minecraft.sounds.SoundSource.PLAYERS,1f,1f);
  }
  public InteractionResultHolder<ItemStack> use(Level level,Player player,InteractionHand hand){
    ItemStack stack=player.getItemInHand(hand);
    ChargedProjectiles loaded=stack.getOrDefault(DataComponents.CHARGED_PROJECTILES,ChargedProjectiles.EMPTY);
    if(crossbow()&&!loaded.isEmpty()){
      if(!level.isClientSide && launch(level,player,projectileFor(loaded.getItems().get(0)),1f,loaded.getItems().get(0),stack,true)){
        stack.remove(DataComponents.CHARGED_PROJECTILES);if(player instanceof ServerPlayer p)ContentEvents.item(p,stack,"onUse",Map.of());fired(player,stack,hand);
      }
      return InteractionResultHolder.sidedSuccess(stack,level.isClientSide);
    }
    if(!throwable()&&ammunition(player).isEmpty())return InteractionResultHolder.fail(stack);
    if(throwable()&&chargeTicks==0){
      if(!level.isClientSide&&launch(level,player,projectileId,1f,stack,stack,false)){
        if(player instanceof ServerPlayer p)ContentEvents.item(p,stack,"onUse",Map.of());fired(player,stack,hand);if(!player.getAbilities().instabuild)stack.shrink(1);
      }
      return InteractionResultHolder.sidedSuccess(stack,level.isClientSide);
    }
    player.startUsingItem(hand);
    if(player instanceof ServerPlayer p){ContentEvents.item(p,stack,"onUse",Map.of());charge(p,stack,"onChargeStart",0);if(crossbow())level.playSound(null,p.getX(),p.getY(),p.getZ(),SoundEvents.CROSSBOW_LOADING_START.value(),net.minecraft.sounds.SoundSource.PLAYERS,1f,1f);}
    return InteractionResultHolder.consume(stack);
  }
  public void releaseUsing(ItemStack stack,Level level,LivingEntity actor,int remaining){
    if(level.isClientSide||!(actor instanceof ServerPlayer player))return;
    int ticks=Math.max(0,${maxUseTicks}-remaining);float power=Math.min(1f,(float)ticks/required(stack,actor));
    charge(player,stack,"onChargeRelease",ticks);if(power<=0)return;
    if(crossbow()&&power<1)return;
    ItemStack ammo=throwable()?stack:ammunition(player);if(ammo.isEmpty())return;
    if(crossbow()){
      stack.set(DataComponents.CHARGED_PROJECTILES,ChargedProjectiles.of(ammo.copyWithCount(1)));
      level.playSound(null,player.getX(),player.getY(),player.getZ(),SoundEvents.CROSSBOW_LOADING_END.value(),net.minecraft.sounds.SoundSource.PLAYERS,1f,1f);
      if(!player.getAbilities().instabuild)ammo.shrink(1);return;
    }
    if(launch(level,player,throwable()?projectileId:projectileFor(ammo),power,ammo,stack,false)){
      fired(player,stack,player.getUsedItemHand());
      if(!player.getAbilities().instabuild)ammo.shrink(1);
    }
  }
}`;
