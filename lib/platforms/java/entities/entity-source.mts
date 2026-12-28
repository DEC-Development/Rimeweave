import { javaRangedAttack } from "./entity-ranged.mts";
import { javaTaming } from "./entity-taming.mts";
import { javaCombat } from "./entity-combat.mts";
import { explosionSource } from "../content/explosion.mts";
import { actionStartEvent, actionStopEvent } from "../../../../sdk/entity-action-runtime.mts";
import { javaGoals, javaGoalWrapper, javaGoalExtras, foodPredicate } from "./entity-ai.mts";
import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import {animationCueEvent,nativeAnimationCues} from "../../../../sdk/entity-timeline.mts";
import { javaViewerVisuals } from "./viewer-visuals.mts";
import { javaResistanceSource } from "./entity-damage.mts";
import { effectiveStates } from "../../../compiler/entities/validate.mts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { projectAssets } from "../../../project/assets.mts";
import type { Config } from "../../../project/types.mts";

export function spawnCategory(e: EntityPlan) {
  const category = e.spawn?.category ?? "creature";
  if (!["monster", "creature", "water_creature", "ambient"].includes(category))
    throw Error("Invalid spawn category: " + e.id);
  return category.toUpperCase();
}

// Enforce terrain constraints for natural spawning, without rejecting command summons.
function spawnRules(e: EntityPlan) {
  const spawn = e.spawn;
  if (!spawn) return "";
  const clauses = spawn.groups.map(group => {
    const {tag, light, height, min, max, weight} = group;
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(tag) ||
        ![min,max,weight,...light??[],...height??[]].every(Number.isSafeInteger) ||
        min < 1 || max < min || weight < 1)
      throw Error("Invalid spawn group: " + e.id);
    const checks = [
      'world.getBiome(pos).is(net.minecraft.tags.TagKey.create(net.minecraft.core.registries.Registries.BIOME,net.minecraft.resources.ResourceLocation.parse("' + tag + '")))',
      group.medium === "water" ? "world.getFluidState(pos).is(net.minecraft.tags.FluidTags.WATER)" :
      group.medium === "lava" ? "world.getFluidState(pos).is(net.minecraft.tags.FluidTags.LAVA)" :
      "world.getBlockState(pos.below()).isSolid() && world.getFluidState(pos).isEmpty()",
    ];
    if (height) checks.push("pos.getY()>=" + height[0] + " && pos.getY()<=" + height[1]);
    if (light) checks.push("brightness>=" + light[0] + " && brightness<=" + light[1]);
    if(group.exposure) checks.push(group.exposure==="surface"?"surface":"!surface");
    if(group.peaceful===false) checks.push("world.getDifficulty()!=net.minecraft.world.Difficulty.PEACEFUL");
    if(group.distance){
      const [min,max]=group.distance;
      if(![min,max].every(Number.isSafeInteger)||min<0||max<min)throw Error("Invalid spawn distance: "+e.id);
      checks.push("world.getNearestPlayer(this,"+min+")==null && world.getNearestPlayer(this,"+max+")!=null");
    }
    for(const block of group.excludedFloor??[]){
      if(!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(block))throw Error("Invalid spawn floor: "+block);
      checks.push('!world.getBlockState(pos.below()).is(net.minecraft.core.registries.BuiltInRegistries.BLOCK.get(net.minecraft.resources.ResourceLocation.parse("'+block+'")))');
    }
    if(group.density){
      const {surface=0,underground=0}=group.density;
      if(![surface,underground].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error("Invalid density: "+e.id);
      // Some sources only supply a surface cap even for underground-only mobs.
      checks.push("world.getEntities(this,getBoundingBox().inflate(32),other->other.getType()==getType() && world.canSeeSky(other.blockPosition())==surface).size() < (surface?"+(surface||underground)+":"+(underground||surface)+")");
    }
    if(group.chance!==undefined){
      if(!(group.chance>0&&group.chance<=1))throw Error("Invalid spawn probability: "+e.id);
      checks.push("random.nextDouble()<"+group.chance);
    }
    return "(" + checks.join(" && ") + ")";
  });
  const fluid=spawn.groups.some(g=>g.medium==="water"||g.medium==="lava");
  return `${fluid?"@Override public boolean checkSpawnObstruction(net.minecraft.world.level.LevelReader world){return world.isUnobstructed(this);}":""}
  @Override public boolean checkSpawnRules(net.minecraft.world.level.LevelAccessor world,MobSpawnType reason){
    if(reason!=MobSpawnType.NATURAL && reason!=MobSpawnType.CHUNK_GENERATION)return super.checkSpawnRules(world,reason);
    var pos=blockPosition();
    boolean surface=world.canSeeSky(pos);
    int brightness=world.getMaxLocalRawBrightness(pos);
    return ${spawn.category==="monster"?"world.getDifficulty()!=net.minecraft.world.Difficulty.PEACEFUL && ":""}(${clauses.join(" || ") || "false"});
  }`;
}

// Java persists base attributes in entity NBT. Loading restores the original roll.
function spawnAttributes(entity: EntityPlan) {
  const ranges = entity.spawnRanges;
  if (!ranges) return "";
  const fields = { health: "MAX_HEALTH", movement: "MOVEMENT_SPEED", attackDamage: "ATTACK_DAMAGE" };
  return (Object.keys(fields) as Array<keyof typeof fields>).map(key => {
    const range = ranges[key];
    if (!range) return "";
    const [min, max] = range;
    if (![min, max].every(Number.isFinite) || min < 0 || max < min || (key === "health" && !min))
      throw Error("Invalid spawn range: " + entity.id + "." + key);
    const value = Number.isInteger(min) && Number.isInteger(max)
      ? min + " + random.nextInt(" + (max - min + 1) + ")"
      : min + " + random.nextDouble() * " + (max - min);
    return "getAttribute(Attributes." + fields[key] + ").setBaseValue(" + value + ");" +
      (key === "health" ? "setHealth(getMaxHealth());" : "");
  }).join("");
}


function nativeLifeCycle(entity: EntityPlan, namespace: string) {
  const combat=javaCombat(entity, namespace);
  const xp = entity.experience;
  if (xp && (!xp.every(Number.isSafeInteger) || xp[0] < 0 || xp[1] < xp[0] || xp[1] > 1000000))
    throw Error("Invalid experience range: " + entity.id);
  const fuse = entity.fuse;
  if (fuse && (!Number.isSafeInteger(fuse.ticks) || fuse.ticks < 0))
    throw Error("Invalid fuse: " + entity.id);
  return {
    fields:combat.fields,
    hurt:combat.hurt,
    init: combat.init+(xp ? `this.xpReward=${xp[0]}+random.nextInt(${xp[1]-xp[0]+1});` : ""),
    tick: combat.tick+(fuse ? `if(!level().isClientSide&&!isRemoved()&&tickCount>=${fuse.ticks}){${explosionSource(fuse.explosion)}discard();return;}` : ""),
  };
}

/** Reuse the common entity texture when using a native Java renderer. */
export function javaEntityTexture(c: Config, entity: EntityPlan) {
  if (entity.appearance?.texture) return entity.appearance.texture;
  const assets = projectAssets(c),
    texture = entity.client?.texture;
  if (assets && !assets.legacy && texture) {
    const path = texture.endsWith(".png") ? texture : texture + ".png";
    if (existsSync(join(assets.root, path))) return c.id + ":" + path;
  }
  return "minecraft:textures/entity/pig/pig.png";
}

export const javaEntityImports = `
import net.minecraft.world.entity.*;
import net.minecraft.world.entity.ai.attributes.*;
import net.minecraft.world.entity.ai.goal.*;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.level.Level;
import net.minecraft.network.syncher.*;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.world.damagesource.DamageSource;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import java.util.ArrayList;
`;

/** Fabric and NeoForge share Minecraft's native goals and synchronized entity data. */
export function javaEntitySource(
  e: EntityPlan,
  clazz: string,
  namespace: string,
  nested = false,
) {
  const states = effectiveStates(e),
    machine = e.stateMachine;
  const life = nativeLifeCycle(e, namespace);
  const pet = javaTaming(e, clazz);
  if (pet) life.tick += pet.tick;
  const initial = machine?.initial;
  const start = JSON.stringify(initial);
  const custom=[...e.behaviors??[],...states.flatMap(state=>state.behaviors)].some(goal=>goal.kind==="custom");
  const eventsClass = `rimeweave.mod_${namespace}.EntityEvents`;
  const timeline=states.map(state=>({name:state.name,cues:nativeAnimationCues(machine?.states[state.name])})).filter(state=>state.cues.length);
  const timelineSource=timeline.length?`
  private int rimeweaveTimelineTick;
  private boolean rimeweaveTimelineStarted;
  private void rimeweaveAdvanceTimeline(){if(!rimeweaveTimelineStarted){rimeweaveTimelineStarted=true;rimeweaveTimelineCue(0);}if(rimeweaveTimelineTick<Integer.MAX_VALUE)rimeweaveTimelineCue(++rimeweaveTimelineTick);}
  private void rimeweaveTimelineCue(int tick){switch(rimeweaveState()){
    ${timeline.map(state=>`case "${state.name}" -> {${state.cues.map(cue=>`if(tick==${cue.tick})${eventsClass}.emit(this,"${namespace}:${e.id}","${namespace}:${animationCueEvent(state.name,cue.index)}");`).join("\n")}}`).join("\n")}
    default -> {}
  }}
  `:"";
  const events = Object.entries(e.events ?? {})
    .map(
      ([name, event]) => `case "${namespace}:${name}" -> {
    ${event.from ? `if(!java.util.List.of(${event.from.map((name) => JSON.stringify(name)).join(",")}).contains(rimeweaveState()))return;` : ""}
    ${event.to ? `if(!rimeweaveState().equals("${event.to}"))rimeweaveSetState("${event.to}");` : ""}
    ${eventsClass}.emit(this,"${namespace}:${e.id}",event);
  }`,
    )
    .join("\n");
  const secondary = Object.entries(e.parallelActions ?? {});
  const channels = [...new Set(secondary.map(([, action]) => action.channel))];
  const trackFields = channels.map((channel, index) => {
    return `private static final EntityDataAccessor<String> RW_ACTION_${index}=SynchedEntityData.defineId(${clazz}.class,EntityDataSerializers.STRING);
    private static final EntityDataAccessor<Long> RW_ACTION_SINCE_${index}=SynchedEntityData.defineId(${clazz}.class,EntityDataSerializers.LONG);`;
  }).join("\n");
  const trackDefaults = channels.map((_, index) => `builder.define(RW_ACTION_${index},"idle");builder.define(RW_ACTION_SINCE_${index},0L);`).join("");
  const trackEvents = channels.map((channel,index) => {
    const set = (name: string, event: string) => `case "${namespace}:${event}" -> {entityData.set(RW_ACTION_${index},"${name}");entityData.set(RW_ACTION_SINCE_${index},level().getGameTime());}`;
    return [set("idle",actionStopEvent(channel)), ...secondary.filter(([,action])=>action.channel===channel).map(([name])=>set(name,actionStartEvent(name)))].join("\n");
  }).join("\n");
  const trackAccess = channels.length ? `
  public String rimeweaveAction(String channel){return switch(channel){${channels.map((name,index)=>`case "${name}" -> entityData.get(RW_ACTION_${index});`).join("")}default->"idle";};}
  public long rimeweaveActionAge(String channel){return Math.max(0L,level().getGameTime()-switch(channel){${channels.map((name,index)=>`case "${name}" -> entityData.get(RW_ACTION_SINCE_${index});`).join("")}default->level().getGameTime();});}
  ` : 'public String rimeweaveAction(String channel){return "idle";} public long rimeweaveActionAge(String channel){return 0L;}';
  const targetData=e.client?`private static final EntityDataAccessor<Integer> RW_VISUAL_TARGET=SynchedEntityData.defineId(${clazz}.class,EntityDataSerializers.INT);
  @Override public void setTarget(LivingEntity target){super.setTarget(target);if(!level().isClientSide){LivingEntity actual=super.getTarget();entityData.set(RW_VISUAL_TARGET,actual==null?-1:actual.getId());}}
  @Override public LivingEntity getTarget(){if(!level().isClientSide)return super.getTarget();var target=level().getEntity(entityData.get(RW_VISUAL_TARGET));return target instanceof LivingEntity living?living:null;}` : pet?.target ? `@Override public void setTarget(LivingEntity target){${pet.target}super.setTarget(target);}` : "";
  const viewer = javaViewerVisuals(e.client?.properties ?? [], clazz);
  const targetDefault = (e.client ? "builder.define(RW_VISUAL_TARGET,-1);" + viewer.defaults : "") + (pet?.defaults ?? "");
  const savePet = pet?.save ?? "";
  const readPet = pet?.load ?? "";
  const spawnAge = pet ? "int spawnAge=getAge();" : "";
  const stateCode = machine
    ? `
  private static final EntityDataAccessor<String> RW_STATE=SynchedEntityData.defineId(${clazz}.class,EntityDataSerializers.STRING);
  private static final EntityDataAccessor<Long> RW_STATE_START=SynchedEntityData.defineId(${clazz}.class,EntityDataSerializers.LONG);
  ${trackFields}
  ${targetData}
  private int rimeweaveTimer;
  ${timelineSource}
  @Override protected void defineSynchedData(SynchedEntityData.Builder builder){super.defineSynchedData(builder);builder.define(RW_STATE,"${initial}");builder.define(RW_STATE_START,0L);${targetDefault}${trackDefaults}}
  public String rimeweaveState(){return entityData.get(RW_STATE);}
  public long rimeweaveStateAge(){return Math.max(0L,level().getGameTime()-entityData.get(RW_STATE_START));}
  private void rimeweaveSetState(String state){
    entityData.set(RW_STATE,state);entityData.set(RW_STATE_START,level().getGameTime());getNavigation().stop();
    ${timeline.length?"rimeweaveTimelineTick=0;rimeweaveTimelineStarted=false;":""}
    double speed=switch(state){${states.map((s) => `case "${s.name}" -> ${s.movement};`).join("")}default -> throw new IllegalArgumentException(state);};
    getAttribute(Attributes.MOVEMENT_SPEED).setBaseValue(speed);
    rimeweaveTimer=switch(state){${states.map((s) => `case "${s.name}" -> ${s.after?.ticks ?? 0};`).join("")}default -> 0;};
    rimeweaveGoals(state);
  }
  @Override public void addAdditionalSaveData(CompoundTag tag){super.addAdditionalSaveData(tag);${savePet}tag.putString("rimeweave_state",rimeweaveState());tag.putInt("rimeweave_state_ticks",rimeweaveTimer);tag.putLong("rimeweave_state_age",rimeweaveStateAge());${timeline.length?'tag.putInt("rimeweave_timeline_tick",rimeweaveTimelineTick);tag.putBoolean("rimeweave_timeline_started",rimeweaveTimelineStarted);':""}}
  @Override public void readAdditionalSaveData(CompoundTag tag){${spawnAge}super.readAdditionalSaveData(tag);${readPet}String state=tag.getString("rimeweave_state");boolean known=java.util.List.of(${states.map((s) => JSON.stringify(s.name)).join(",")}).contains(state);if(!known)state="${initial}";rimeweaveSetState(state);if(known&&tag.contains("rimeweave_state_age"))entityData.set(RW_STATE_START,level().getGameTime()-Math.max(0L,tag.getLong("rimeweave_state_age")));if(known&&rimeweaveTimer>0&&tag.contains("rimeweave_state_ticks"))rimeweaveTimer=Math.min(rimeweaveTimer,Math.max(0,tag.getInt("rimeweave_state_ticks")));${timeline.length?'if(known){rimeweaveTimelineTick=tag.contains("rimeweave_timeline_tick")?Math.max(0,tag.getInt("rimeweave_timeline_tick")):(int)Math.min(Integer.MAX_VALUE,rimeweaveStateAge());rimeweaveTimelineStarted=!tag.contains("rimeweave_timeline_started")||tag.getBoolean("rimeweave_timeline_started");}':""}}
  ${custom?"private final java.util.ArrayDeque<String> rwPendingEvents=new java.util.ArrayDeque<>();":""}
  @Override public void tick(){super.tick();${life.tick}${e.bossBar ? "updateBossBar();" : ""}${custom?"while(!rwPendingEvents.isEmpty())rimeweaveEvent(rwPendingEvents.remove());":""}${timeline.length?"if(!level().isClientSide)rimeweaveAdvanceTimeline();":""}if(!level().isClientSide && rimeweaveTimer>0 && --rimeweaveTimer==0){switch(rimeweaveState()){
    ${states
      .filter((s) => s.after)
      .map((s) => `case "${s.name}" -> rimeweaveEvent("${namespace}:${s.after!.event}");`)
      .join("")}
    default -> {}
  }}}
  private void rimeweaveGoals(String state){
    if(rimeweaveOwnedGoals==null)rimeweaveOwnedGoals=new ArrayList<>();
    for(Goal goal:rimeweaveOwnedGoals){goalSelector.removeGoal(goal);targetSelector.removeGoal(goal);}rimeweaveOwnedGoals.clear();
    switch(state){${states.map((s) => `case "${s.name}" -> {${javaGoals(s.behaviors,e.navigation)}}`).join("")}default -> {}}
  }
  @Override protected void registerGoals(){${pet?.goals ?? ""}rimeweaveGoals("${initial}");}
  `
    : `${targetData}${pet ? `
  @Override public void addAdditionalSaveData(CompoundTag tag){super.addAdditionalSaveData(tag);${savePet}}
  @Override public void readAdditionalSaveData(CompoundTag tag){${spawnAge}super.readAdditionalSaveData(tag);${readPet}}` : ""}${targetDefault?`@Override protected void defineSynchedData(SynchedEntityData.Builder builder){super.defineSynchedData(builder);${targetDefault}}`:""}public String rimeweaveState(){return null;} public long rimeweaveStateAge(){return 0L;} @Override protected void registerGoals(){${pet?.goals ?? ""}${javaGoals(e.behaviors ?? [],e.navigation)}}`;
  const parent = pet ? "TamableAnimal" : e.breeding ? "net.minecraft.world.entity.animal.Animal" : "PathfinderMob";
  const breeding = e.breeding
    ? `@Override public boolean isFood(net.minecraft.world.item.ItemStack stack){return ${foodPredicate(e.breeding.foods)};}
  @Override public AgeableMob getBreedOffspring(net.minecraft.server.level.ServerLevel level,AgeableMob other){return (AgeableMob)getType().create(level);}`
    : pet ? `@Override public boolean isFood(net.minecraft.world.item.ItemStack stack){return false;}
  @Override public AgeableMob getBreedOffspring(net.minecraft.server.level.ServerLevel level,AgeableMob other){return null;}` : "";
  const ranged=(behaviors:EntityPlan["behaviors"])=>behaviors?.find(goal=>goal.kind==="rangedAttack");
  const hasRanged=!!ranged(e.behaviors)||states.some(state=>!!ranged(state.behaviors));
  const rangedMethod=javaRangedAttack(namespace,ranged(e.behaviors),states.map(s=>({name:s.name,attack:ranged(s.behaviors)})));
  const navigation=e.navigation??"walk";
  const navigationClass={walk:"",fly:"FlyingPathNavigation",swim:"WaterBoundPathNavigation",amphibious:"AmphibiousPathNavigation"}[navigation];
  const opensDoors=[...e.behaviors??[],...states.flatMap(state=>state.behaviors)].some(goal=>goal.kind==="openDoor");
  const navigationCode=opensDoors?`@Override protected net.minecraft.world.entity.ai.navigation.PathNavigation createNavigation(Level level){var navigation=new net.minecraft.world.entity.ai.navigation.GroundPathNavigation(this,level);navigation.setCanOpenDoors(true);return navigation;}`:navigationClass?`@Override protected net.minecraft.world.entity.ai.navigation.PathNavigation createNavigation(Level level){return new net.minecraft.world.entity.ai.navigation.${navigationClass}(this,level);}`:"";
  const moveControl=navigation==="fly"?`moveControl=new net.minecraft.world.entity.ai.control.FlyingMoveControl(this,10,true);`:(navigation==="swim"||navigation==="amphibious")?`moveControl=new net.minecraft.world.entity.ai.control.SmoothSwimmingMoveControl(this,85,10,0.02f,0.1f,true);lookControl=new net.minecraft.world.entity.ai.control.SmoothSwimmingLookControl(this,10);`:"";
  const seat=e.rideable?.seat??[0,e.size.height*0.8,0];
  const passengers=e.rideable?.passengers?.map(type => typeof type === "string" ? type : namespace + ":" + type.id);
  if(passengers?.some(id=>!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)))throw Error("Invalid passenger: "+e.id);
  const allowed=passengers?'java.util.List.of('+passengers.map(id=>JSON.stringify(id)).join(",")+').contains(net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(passenger.getType()).toString())':'passenger instanceof Player';
  const riding=e.rideable?`
    @Override public boolean canAddPassenger(Entity passenger){return ${pet ? `(isTame()?(${pet.allowed}):(${allowed}))` : allowed}&&getPassengers().isEmpty();}
    @Override protected net.minecraft.world.phys.Vec3 getPassengerAttachmentPoint(Entity passenger,EntityDimensions dimensions,float scale){${pet?.playerSeat ?? ""}return new net.minecraft.world.phys.Vec3(${seat[0]}*scale,${seat[1]}*scale,${seat[2]}*scale);}
    ${pet||e.rideable.control!==false?`@Override public LivingEntity getControllingPassenger(){return ${pet ? "isSaddled() && " : ""}getFirstPassenger() instanceof Player player?player:null;}
    @Override protected void tickRidden(Player player,net.minecraft.world.phys.Vec3 input){super.tickRidden(player,input);setYRot(player.getYRot());setXRot(player.getXRot()*0.5F);yBodyRot=getYRot();yHeadRot=getYRot();getNavigation().stop();}
    @Override protected net.minecraft.world.phys.Vec3 getRiddenInput(Player player,net.minecraft.world.phys.Vec3 input){return new net.minecraft.world.phys.Vec3(player.xxa,0,player.zza);}
    @Override protected float getRiddenSpeed(Player player){return (float)getAttributeValue(Attributes.MOVEMENT_SPEED);}`:""}`:"";
  const interfaces = [
    e.client?.hitboxes && "rimeweave.mod_"+namespace+".GameAccess.Animated",
    viewer.fields && "rimeweave.mod_"+namespace+".GameAccess.ViewerVisuals",
    hasRanged && "net.minecraft.world.entity.monster.RangedAttackMob",
    e.rideable && eventsClass + ".Rideable",
    pet && "Saddleable",
  ].filter(Boolean);
  return `public ${nested ? "static " : ""}class ${clazz} extends ${parent} ${interfaces.length ? "implements "+interfaces.join(", "):""}{
  ${viewer.fields}
  ${javaGoalWrapper}
  ${javaGoalExtras([...e.behaviors??[],...states.flatMap(state=>state.behaviors)],namespace)}
  private ArrayList<Goal> rimeweaveOwnedGoals;
  private void rimeweaveGoal(int priority,Goal goal,boolean targeting){if(rimeweaveOwnedGoals==null)rimeweaveOwnedGoals=new ArrayList<>();rimeweaveOwnedGoals.add(goal);(targeting?targetSelector:goalSelector).addGoal(priority,goal);}
  public ${clazz}(EntityType<? extends ${parent}> type,Level level){super(type,level);${spawnAttributes(e)}${life.init}${moveControl}${e.gravity === false || navigation==="fly" ? "setNoGravity(true);" : ""}${initial ? `rimeweaveSetState(${start});` : ""}}
  ${life.fields}
  ${Math.max(e.health, e.spawnRanges?.health?.[1] ?? 0) > 1024 ? `
  // 1.21.1 caps generic.max_health at 1024. Keep the native saved base and
  // modifier order, but lift that ceiling only for this entity's health.
  @Override public double getAttributeValue(net.minecraft.core.Holder<Attribute> key){
    if(key!=Attributes.MAX_HEALTH || getAttributeBaseValue(key)<=1024)return super.getAttributeValue(key);
    var health=getAttribute(key);
    double base=health.getBaseValue();
    var modifiers=health.getModifiers();
    for(var m:modifiers)if(m.operation()==AttributeModifier.Operation.ADD_VALUE)base+=m.amount();
    double total=base;
    for(var m:modifiers)if(m.operation()==AttributeModifier.Operation.ADD_MULTIPLIED_BASE)total+=base*m.amount();
    for(var m:modifiers)if(m.operation()==AttributeModifier.Operation.ADD_MULTIPLIED_TOTAL)total*=1+m.amount();
    return Math.max(1,total);
  }` : ""}
  ${spawnRules(e)}
  public static AttributeSupplier.Builder attributes(){return PathfinderMob.createMobAttributes().add(Attributes.MAX_HEALTH,${e.health}).add(Attributes.MOVEMENT_SPEED,${e.movement ?? 0}).add(Attributes.FOLLOW_RANGE,${e.followRange ?? 16}).add(Attributes.ATTACK_DAMAGE,${e.attackDamage ?? 0})${e.knockbackResistance !== undefined ? `.add(Attributes.KNOCKBACK_RESISTANCE,${e.knockbackResistance})` : ""}${navigation==="fly"?`.add(Attributes.FLYING_SPEED,${e.movement??0})`:""};}
  ${navigationCode}
  ${riding}${pet?.methods ?? ""}

  ${e.canClimb?"@Override public boolean onClimbable(){return super.onClimbable()||horizontalCollision;}":""}
  ${rangedMethod}
  ${breeding}
  ${e.bossBar ? `
  private final net.minecraft.server.level.ServerBossEvent rwBoss = new net.minecraft.server.level.ServerBossEvent(
      net.minecraft.network.chat.Component.literal(${JSON.stringify(e.bossBar.name)}),
      net.minecraft.world.BossEvent.BossBarColor.RED, net.minecraft.world.BossEvent.BossBarOverlay.PROGRESS);
  private void updateBossBar() {
    if (!(level() instanceof net.minecraft.server.level.ServerLevel server)) return;
    if (!isAlive()) { rwBoss.removeAllPlayers(); return; }
    rwBoss.setProgress(Math.min(1F, getHealth() / getMaxHealth()));
    if (tickCount != 1 && tickCount % 5 != 0) return;
    rwBoss.setDarkenScreen(${e.bossBar.darkenSky ?? false});
    double range = ${e.bossBar.range ?? 32}D;
    for (var player : java.util.List.copyOf(rwBoss.getPlayers()))
      if (player.level() != server || player.isRemoved() || player.isSpectator() || distanceToSqr(player) > range * range)
        rwBoss.removePlayer(player);
    for (var player : server.players())
      if (!player.isSpectator() && distanceToSqr(player) <= range * range) rwBoss.addPlayer(player);
  }
  @Override public void remove(net.minecraft.world.entity.Entity.RemovalReason reason) {
    rwBoss.removeAllPlayers();
    super.remove(reason);
  }` : ""}
  ${!machine && (life.tick || e.bossBar) ? `@Override public void tick(){super.tick();${life.tick}${e.bossBar ? "updateBossBar();" : ""}}` : ""}
  ${stateCode}
  ${trackAccess}
  public void rimeweaveEvent(String event){if(level().isClientSide)return;${custom&&machine?`if(rimeweave.mod_${namespace}.GameEvents.insideScriptGoal()){rwPendingEvents.add(event);return;}`:""}switch(event){${events}${trackEvents}${states.map(state=>`case "${namespace}:rw_set_state_${state.name}" -> {if(!rimeweaveState().equals("${state.name}"))rimeweaveSetState("${state.name}");}`).join("")}default -> throw new IllegalArgumentException("Unknown entity event: "+event);}}
  ${e.triggers?.hurt || e.damageResistance || life.hurt ? `@Override public boolean hurt(DamageSource source,float damage){${javaResistanceSource(e)}${life.hurt}boolean applied=super.hurt(source,damage);${e.triggers?.hurt?`if(applied&&!level().isClientSide)rimeweaveEvent("${namespace}:${e.triggers.hurt}");`:""}return applied;}` : ""}
  ${e.triggers?.interact||e.rideable ? `@Override ${pet||e.breeding?"public":"protected"} InteractionResult mobInteract(Player player,InteractionHand hand){${e.triggers?.interact?`if(!level().isClientSide)rimeweaveEvent("${namespace}:${e.triggers.interact}");`:""}${pet ? pet.interact : e.rideable?`if(!player.isSecondaryUseActive()&&getPassengers().isEmpty()){if(!level().isClientSide)player.startRiding(this);return InteractionResult.sidedSuccess(level().isClientSide);}`:""}return ${e.breeding||e.rideable ? "super.mobInteract(player,hand)" : "InteractionResult.sidedSuccess(level().isClientSide)"};}` : ""}
}`;
}

/** Watch queues are scoped to an actual server, so inactive bindings retain no event backlog. */
export function javaEntityEventsSource(namespace: string) {
  return `package rimeweave.mod_${namespace};
import java.util.*;
import net.minecraft.world.entity.Entity;
public final class EntityEvents {
  public interface Rideable { boolean canAddPassenger(Entity passenger); }
  private static final Map<Object,Map<String,List<String>>> WATCHES=new WeakHashMap<>();
  public static void watch(Object server,String type,boolean enabled){synchronized(WATCHES){
    if(enabled)WATCHES.computeIfAbsent(server,key->new HashMap<>()).computeIfAbsent(type,key->new ArrayList<>());
    else {Map<String,List<String>> types=WATCHES.get(server);if(types!=null){types.remove(type);if(types.isEmpty())WATCHES.remove(server);}}
  }}
  public static void emit(Entity entity,String type,String event){synchronized(WATCHES){
    Map<String,List<String>> types=WATCHES.get(entity.getServer());if(types==null)return;
    List<String> pending=types.get(type);if(pending!=null)pending.add(entity.getStringUUID()+"\\t"+event);
  }}
  public static List<String> drain(Object server,String type){synchronized(WATCHES){
    Map<String,List<String>> types=WATCHES.get(server);if(types==null)return List.of();
    List<String> pending=types.get(type);if(pending==null)return List.of();List<String> result=new ArrayList<>(pending);pending.clear();return result;
  }}
}`;
}
