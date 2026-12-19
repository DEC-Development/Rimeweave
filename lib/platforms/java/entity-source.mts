import { javaGoals, javaGoalWrapper, foodPredicate } from "./entity-ai.mts";
import type { EntityDefinition } from "../../../sdk/entity.mts";
import {animationCueEvent,nativeAnimationCues} from "../../../sdk/entity-timeline.mts";
import { javaResistanceSource } from "./entity-damage.mts";
import { effectiveStates } from "../../compiler/entities/validate.mts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { projectAssets } from "../../project/assets.mts";
import type { Config } from "../../project/types.mts";

/** Reuse the common entity texture when using a native Java renderer. */
export function javaEntityTexture(c: Config, entity: EntityDefinition) {
  if (entity.java?.texture) return entity.java.texture;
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
  e: EntityDefinition,
  clazz: string,
  namespace: string,
  nested = false,
) {
  const states = effectiveStates(e),
    machine = e.stateMachine;
  const initial = machine?.initial;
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
  const stateCode = machine
    ? `
  private static final EntityDataAccessor<String> RW_STATE=SynchedEntityData.defineId(${clazz}.class,EntityDataSerializers.STRING);
  private static final EntityDataAccessor<Long> RW_STATE_START=SynchedEntityData.defineId(${clazz}.class,EntityDataSerializers.LONG);
  private int rimeweaveTimer;
  ${timelineSource}
  @Override protected void defineSynchedData(SynchedEntityData.Builder builder){super.defineSynchedData(builder);builder.define(RW_STATE,"${initial}");builder.define(RW_STATE_START,0L);}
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
  @Override public void addAdditionalSaveData(CompoundTag tag){super.addAdditionalSaveData(tag);tag.putString("rimeweave_state",rimeweaveState());tag.putInt("rimeweave_state_ticks",rimeweaveTimer);tag.putLong("rimeweave_state_age",rimeweaveStateAge());${timeline.length?'tag.putInt("rimeweave_timeline_tick",rimeweaveTimelineTick);tag.putBoolean("rimeweave_timeline_started",rimeweaveTimelineStarted);':""}}
  @Override public void readAdditionalSaveData(CompoundTag tag){super.readAdditionalSaveData(tag);String state=tag.getString("rimeweave_state");boolean known=java.util.List.of(${states.map((s) => JSON.stringify(s.name)).join(",")}).contains(state);if(!known)state="${initial}";rimeweaveSetState(state);if(known&&tag.contains("rimeweave_state_age"))entityData.set(RW_STATE_START,level().getGameTime()-Math.max(0L,tag.getLong("rimeweave_state_age")));if(known&&rimeweaveTimer>0&&tag.contains("rimeweave_state_ticks"))rimeweaveTimer=Math.min(rimeweaveTimer,Math.max(0,tag.getInt("rimeweave_state_ticks")));${timeline.length?'if(known){rimeweaveTimelineTick=tag.contains("rimeweave_timeline_tick")?Math.max(0,tag.getInt("rimeweave_timeline_tick")):(int)Math.min(Integer.MAX_VALUE,rimeweaveStateAge());rimeweaveTimelineStarted=!tag.contains("rimeweave_timeline_started")||tag.getBoolean("rimeweave_timeline_started");}':""}}
  @Override public void tick(){super.tick();${timeline.length?"if(!level().isClientSide)rimeweaveAdvanceTimeline();":""}if(!level().isClientSide && rimeweaveTimer>0 && --rimeweaveTimer==0){switch(rimeweaveState()){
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
  @Override protected void registerGoals(){rimeweaveGoals("${initial}");}
  `
    : `public String rimeweaveState(){return null;} public long rimeweaveStateAge(){return 0L;} @Override protected void registerGoals(){${javaGoals(e.behaviors ?? [],e.navigation)}}`;
  const parent = e.breeding ? "net.minecraft.world.entity.animal.Animal" : "PathfinderMob";
  const breeding = e.breeding
    ? `@Override public boolean isFood(net.minecraft.world.item.ItemStack stack){return ${foodPredicate(e.breeding.foods)};}
  @Override public AgeableMob getBreedOffspring(net.minecraft.server.level.ServerLevel level,AgeableMob other){return (AgeableMob)getType().create(level);}`
    : "";
  const ranged=(behaviors:EntityDefinition["behaviors"])=>behaviors?.find(goal=>goal.kind==="rangedAttack");
  const hasRanged=!!ranged(e.behaviors)||states.some(state=>!!ranged(state.behaviors));
  const rangedMethod=hasRanged?`@Override public void performRangedAttack(LivingEntity target,float power){if(level().isClientSide)return;${machine?`String projectile=switch(rimeweaveState()){${states.filter(state=>ranged(state.behaviors)).map(state=>`case "${state.name}" -> "${ranged(state.behaviors)!.projectile}";`).join("")}default -> null;};if(projectile==null)return;`:`String projectile="${ranged(e.behaviors)?.projectile}";`}rimeweave.mod_${namespace}.ContentInit.launchAt(level(),this,target,projectile);}`:"";
  const navigation=e.navigation??"walk";
  const navigationClass={walk:"",fly:"FlyingPathNavigation",swim:"WaterBoundPathNavigation",amphibious:"AmphibiousPathNavigation"}[navigation];
  const navigationCode=navigationClass?`@Override protected net.minecraft.world.entity.ai.navigation.PathNavigation createNavigation(Level level){return new net.minecraft.world.entity.ai.navigation.${navigationClass}(this,level);}`:"";
  const moveControl=navigation==="fly"?`moveControl=new net.minecraft.world.entity.ai.control.FlyingMoveControl(this,10,true);`:(navigation==="swim"||navigation==="amphibious")?`moveControl=new net.minecraft.world.entity.ai.control.SmoothSwimmingMoveControl(this,85,10,0.02f,0.1f,true);lookControl=new net.minecraft.world.entity.ai.control.SmoothSwimmingLookControl(this,10);`:"";
  return `public ${nested ? "static " : ""}class ${clazz} extends ${parent} ${hasRanged?"implements net.minecraft.world.entity.monster.RangedAttackMob":""}{
  ${javaGoalWrapper}
  private ArrayList<Goal> rimeweaveOwnedGoals;
  private void rimeweaveGoal(int priority,Goal goal,boolean targeting){if(rimeweaveOwnedGoals==null)rimeweaveOwnedGoals=new ArrayList<>();rimeweaveOwnedGoals.add(goal);(targeting?targetSelector:goalSelector).addGoal(priority,goal);}
  public ${clazz}(EntityType<? extends ${parent}> type,Level level){super(type,level);${moveControl}${e.gravity === false || navigation==="fly" ? "setNoGravity(true);" : ""}${initial ? `rimeweaveSetState("${initial}");` : ""}}
  public static AttributeSupplier.Builder attributes(){return PathfinderMob.createMobAttributes().add(Attributes.MAX_HEALTH,${e.health}).add(Attributes.MOVEMENT_SPEED,${e.movement ?? 0}).add(Attributes.FOLLOW_RANGE,${e.followRange ?? 16}).add(Attributes.ATTACK_DAMAGE,${e.attackDamage ?? 0})${navigation==="fly"?`.add(Attributes.FLYING_SPEED,${e.movement??0})`:""};}
  ${navigationCode}
  ${navigation==="swim"?"@Override public boolean canBreatheUnderwater(){return true;}":""}
  ${e.canClimb?"@Override public boolean onClimbable(){return super.onClimbable()||horizontalCollision;}":""}
  ${rangedMethod}
  ${breeding}
  ${stateCode}
  public void rimeweaveEvent(String event){if(level().isClientSide)return;switch(event){${events}default -> throw new IllegalArgumentException("Unknown entity event: "+event);}}
  ${e.triggers?.hurt || e.damageResistance ? `@Override public boolean hurt(DamageSource source,float damage){${javaResistanceSource(e)}boolean applied=super.hurt(source,damage);${e.triggers?.hurt?`if(applied&&!level().isClientSide)rimeweaveEvent("${namespace}:${e.triggers.hurt}");`:""}return applied;}` : ""}
  ${e.triggers?.interact ? `@Override protected InteractionResult mobInteract(Player player,InteractionHand hand){if(!level().isClientSide)rimeweaveEvent("${namespace}:${e.triggers.interact}");return ${e.breeding ? "super.mobInteract(player,hand)" : "InteractionResult.sidedSuccess(level().isClientSide)"};}` : ""}
}`;
}

/** Watch queues are scoped to an actual server, so inactive bindings retain no event backlog. */
export function javaEntityEventsSource(namespace: string) {
  return `package rimeweave.mod_${namespace};
import java.util.*;
import net.minecraft.world.entity.Entity;
public final class EntityEvents {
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
