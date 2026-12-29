import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import { foodPredicate } from "./entity-ai.mts";

/** Age and ownership use the vanilla TamableAnimal save and network fields. */
export function javaTaming(entity: EntityPlan, clazz: string) {
  const pet = entity.rideable?.taming;
  if (!pet) return;
  const babyScale = entity.variants?.flat().find(v => v.scale !== undefined && v.scale < 1)?.scale ?? 0.5;
  const [x, y, z] = pet.seat;
  const feed = Object.entries(pet.growthFoods ?? {}).map(([item, fraction]) => `
      if (isTame() && isBaby() && ${foodPredicate([item])}) {
        if (!level().isClientSide) {
          stack.consume(1, player);
          ageUp(${Math.round(fraction * pet.growthTicks / 20)}, true);
        }
        return InteractionResult.sidedSuccess(level().isClientSide);
      }`).join("");
  return {
    defaults: "builder.define(RW_SADDLED,false);",
    save: `tag.putBoolean("Saddle",isSaddled());`,
    load: `
      // Old saves represented young mounts only by their scale attribute.
      if (!tag.contains("Age")) {
        var size=getAttribute(Attributes.SCALE);
        if (Math.abs(size.getBaseValue()-${babyScale})<0.0001) {
          size.setBaseValue(1);
          setAge(-${pet.growthTicks});
        } else if (!tag.contains("attributes") && !tag.contains("Attributes")) setAge(spawnAge);
      }
      entityData.set(RW_SADDLED,isSaddleable() && tag.getBoolean("Saddle"));`,
    goals: `goalSelector.addGoal(6,new FollowOwnerGoal(this,1.0,10f,2f));
      goalSelector.addGoal(3,new SitWhenOrderedToGoal(this));`,
    tick: pet.angerTicks ? `if(!level().isClientSide)setAggressive(!isTame() && tickCount<angryUntil);` : "",
    target: pet.angerTicks ? `if(!isTame() && target!=null && target!=getTarget())angryUntil=tickCount+${pet.angerTicks};` : "",
    playerSeat: `if (passenger instanceof Player) return new net.minecraft.world.phys.Vec3(${x},${y},${z}).scale(scale).yRot(-getYRot()*net.minecraft.util.Mth.DEG_TO_RAD);`,
    allowed: `passenger instanceof Player && ${pet.bareback ? "isSaddleable()" : "isSaddled()"} && !isOrderedToSit()`,
    methods: `
    private static final EntityDataAccessor<Boolean> RW_SADDLED=SynchedEntityData.defineId(${clazz}.class,EntityDataSerializers.BOOLEAN);
    @Override public boolean isSaddled(){return entityData.get(RW_SADDLED);}
    @Override public boolean isSaddleable(){return isAlive() && isTame()${pet.babyOnly ? " && !isBaby()" : ""};}
    @Override public void equipSaddle(net.minecraft.world.item.ItemStack saddle,net.minecraft.sounds.SoundSource sound){
      entityData.set(RW_SADDLED,true);
      if(sound!=null)level().playSound(null,this,net.minecraft.sounds.SoundEvents.PIG_SADDLE,sound,0.5f,1f);
    }
    @Override protected void dropCustomDeathLoot(net.minecraft.server.level.ServerLevel level,DamageSource source,boolean byPlayer){
      super.dropCustomDeathLoot(level,source,byPlayer);
      if(isSaddled())spawnAtLocation(net.minecraft.world.item.Items.SADDLE);
    }
    @Override public float getAgeScale(){return isBaby()?${babyScale}f:1f;}
    @Override public SpawnGroupData finalizeSpawn(net.minecraft.world.level.ServerLevelAccessor level,net.minecraft.world.DifficultyInstance difficulty,MobSpawnType reason,SpawnGroupData group){
      // The weighted variant roll already chose the age.
      return super.finalizeSpawn(level,difficulty,reason,new AgeableMob.AgeableMobGroupData(false));
    }
    @Override protected void applyTamingSideEffects(){
      if(!isTame())return;
      getAttribute(Attributes.MAX_HEALTH).setBaseValue(${pet.babyOnly ? `isBaby()?${entity.health}:` : ""}${pet.health});
      setHealth(getMaxHealth());
      ${pet.movement !== undefined ? `if(!isBaby())getAttribute(Attributes.MOVEMENT_SPEED).setBaseValue(${pet.movement});` : ""}
      ${pet.attackDamage !== undefined ? `getAttribute(Attributes.ATTACK_DAMAGE).setBaseValue(${pet.attackDamage});` : ""}
    }
    ${pet.babyOnly ? `@Override protected void ageBoundaryReached(){
      super.ageBoundaryReached();
      if(!isBaby() && isTame())applyTamingSideEffects();
    }` : ""}
    ${pet.angerTicks ? "private int angryUntil;" : ""}`,
    interact: `
      var stack=player.getItemInHand(hand);
      if (!isTame()${pet.babyOnly ? " && isBaby()" : ""}${pet.angerTicks ? " && !isAggressive()" : ""} && ${foodPredicate([pet.item])}) {
        if (!level().isClientSide) {
          stack.consume(1,player);
          boolean success=random.nextDouble()<${pet.probability};
          if (success) {
            tame(player);
            setTarget(null);
            getNavigation().stop();
            ejectPassengers();
            setPersistenceRequired();
          }
          level().broadcastEntityEvent(this,(byte)(success?7:6));
        }
        return InteractionResult.sidedSuccess(level().isClientSide);
      }${feed}
      if (isSaddleable() && !isSaddled() && stack.is(net.minecraft.world.item.Items.SADDLE)) {
        if (!level().isClientSide) {
          equipSaddle(stack,net.minecraft.sounds.SoundSource.NEUTRAL);
          stack.consume(1,player);
        }
        return InteractionResult.sidedSuccess(level().isClientSide);
      }
      if (isOwnedBy(player) && player.isSecondaryUseActive() && stack.isEmpty() && !isVehicle()) {
        if (!level().isClientSide) {
          setOrderedToSit(!isOrderedToSit());
          getNavigation().stop();
          setTarget(null);
        }
        return InteractionResult.sidedSuccess(level().isClientSide);
      }
      if (!player.isSecondaryUseActive() && canAddPassenger(player)) {
        if (!level().isClientSide && !player.startRiding(this)) return InteractionResult.PASS;
        return InteractionResult.sidedSuccess(level().isClientSide);
      }
      `,
  };
}
