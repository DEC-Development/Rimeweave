import type { EntityDefinition, EntityBehavior } from "../../../sdk/entity.mts";
import { effectiveStates } from "../../compiler/entities/validate.mts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { projectAssets } from "../../project/assets.mts";
import type { Config } from "../../project/types.mts";

/** Reuse the common entity texture when using a native Java renderer. */
export function javaEntityTexture(c: Config, entity: EntityDefinition) {
  if (entity.java?.texture) return entity.java.texture;
  const assets=projectAssets(c), texture=entity.client?.texture;
  if (assets && !assets.legacy && texture) {
    const path=texture.endsWith(".png")?texture:texture+".png";
    if (existsSync(join(assets.root,path))) return c.id+":"+path;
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

function goals(behaviors: EntityBehavior[]) {
  return behaviors
    .map((b) =>
      b.kind === "wander"
        ? `rimeweaveGoal(${b.priority},new RandomStrollGoal(this,${b.speedMultiplier ?? 1}));`
        : `rimeweaveGoal(${b.priority},new LookAtPlayerGoal(this,Player.class,${b.distance ?? 8}f,${b.probability ?? 0.02}f));`,
    )
    .join("\n");
}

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
  private int rimeweaveTimer;
  @Override protected void defineSynchedData(SynchedEntityData.Builder builder){super.defineSynchedData(builder);builder.define(RW_STATE,"${initial}");}
  public String rimeweaveState(){return entityData.get(RW_STATE);}
  private void rimeweaveSetState(String state){
    entityData.set(RW_STATE,state);getNavigation().stop();
    double speed=switch(state){${states.map((s) => `case "${s.name}" -> ${s.movement};`).join("")}default -> throw new IllegalArgumentException(state);};
    getAttribute(Attributes.MOVEMENT_SPEED).setBaseValue(speed);
    rimeweaveTimer=switch(state){${states.map((s) => `case "${s.name}" -> ${s.after?.ticks ?? 0};`).join("")}default -> 0;};
    rimeweaveGoals(state);
  }
  @Override public void addAdditionalSaveData(CompoundTag tag){super.addAdditionalSaveData(tag);tag.putString("rimeweave_state",rimeweaveState());tag.putInt("rimeweave_state_ticks",rimeweaveTimer);}
  @Override public void readAdditionalSaveData(CompoundTag tag){super.readAdditionalSaveData(tag);String state=tag.getString("rimeweave_state");boolean known=java.util.List.of(${states.map((s) => JSON.stringify(s.name)).join(",")}).contains(state);if(!known)state="${initial}";rimeweaveSetState(state);if(known&&rimeweaveTimer>0&&tag.contains("rimeweave_state_ticks"))rimeweaveTimer=Math.min(rimeweaveTimer,Math.max(0,tag.getInt("rimeweave_state_ticks")));}
  @Override public void tick(){super.tick();if(!level().isClientSide && rimeweaveTimer>0 && --rimeweaveTimer==0){switch(rimeweaveState()){
    ${states
      .filter((s) => s.after)
      .map((s) => `case "${s.name}" -> rimeweaveEvent("${namespace}:${s.after!.event}");`)
      .join("")}
    default -> {}
  }}}
  private void rimeweaveGoals(String state){
    if(rimeweaveOwnedGoals==null)rimeweaveOwnedGoals=new ArrayList<>();
    for(Goal goal:rimeweaveOwnedGoals)goalSelector.removeGoal(goal);rimeweaveOwnedGoals.clear();
    switch(state){${states.map((s) => `case "${s.name}" -> {${goals(s.behaviors)}}`).join("")}default -> {}}
  }
  @Override protected void registerGoals(){rimeweaveGoals("${initial}");}
  `
    : `public String rimeweaveState(){return null;} @Override protected void registerGoals(){${goals(e.behaviors ?? [])}}`;
  return `public ${nested ? "static " : ""}class ${clazz} extends PathfinderMob {
  private ArrayList<Goal> rimeweaveOwnedGoals;
  private void rimeweaveGoal(int priority,Goal goal){if(rimeweaveOwnedGoals==null)rimeweaveOwnedGoals=new ArrayList<>();rimeweaveOwnedGoals.add(goal);goalSelector.addGoal(priority,goal);}
  public ${clazz}(EntityType<? extends PathfinderMob> type,Level level){super(type,level);${e.gravity === false ? "setNoGravity(true);" : ""}${initial ? `rimeweaveSetState("${initial}");` : ""}}
  public static AttributeSupplier.Builder attributes(){return PathfinderMob.createMobAttributes().add(Attributes.MAX_HEALTH,${e.health}).add(Attributes.MOVEMENT_SPEED,${e.movement ?? 0});}
  ${stateCode}
  public void rimeweaveEvent(String event){if(level().isClientSide)return;switch(event){${events}default -> throw new IllegalArgumentException("Unknown entity event: "+event);}}
  ${e.triggers?.hurt ? `@Override public boolean hurt(DamageSource source,float damage){boolean applied=super.hurt(source,damage);if(applied&&!level().isClientSide)rimeweaveEvent("${namespace}:${e.triggers.hurt}");return applied;}` : ""}
  ${e.triggers?.interact ? `@Override protected InteractionResult mobInteract(Player player,InteractionHand hand){if(!level().isClientSide)rimeweaveEvent("${namespace}:${e.triggers.interact}");return InteractionResult.sidedSuccess(level().isClientSide);}` : ""}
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
