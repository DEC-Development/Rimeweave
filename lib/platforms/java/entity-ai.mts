import type {
  EntityBehavior,
  EntityCondition,
  TargetFamily,
  EntityTarget,
} from "../../../sdk/entity-ai.mts";
import { controls, condition, isTargetGoal } from "../../compiler/entities/ai.mts";

const families: Record<TargetFamily, string> = {
  player: "Player",
  zombie: "net.minecraft.world.entity.monster.Zombie",
  skeleton: "net.minecraft.world.entity.monster.AbstractSkeleton",
  creeper: "net.minecraft.world.entity.monster.Creeper",
  wolf: "net.minecraft.world.entity.animal.Wolf",
  pig: "net.minecraft.world.entity.animal.Pig",
  cow: "net.minecraft.world.entity.animal.Cow",
  rabbit: "net.minecraft.world.entity.animal.Rabbit",
  monster: "net.minecraft.world.entity.monster.Enemy",
  villager: "net.minecraft.world.entity.npc.Villager",
  spider: "net.minecraft.world.entity.monster.Spider",
  witch: "net.minecraft.world.entity.monster.Witch",
  slime: "net.minecraft.world.entity.monster.Slime",
};
const f = (number: number) => String(number) + "f";
function targets(values: readonly EntityTarget[]) {
  return values
    .map((value) =>
      Object.hasOwn(families, value)
        ? "target instanceof " + families[value as TargetFamily]
        : `net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(target.getType()).toString().equals(${JSON.stringify(value)})`,
    )
    .join(" || ");
}
export function foodPredicate(items: readonly string[], parameter = "stack") {
  return items
    .map(
      (id) =>
        `net.minecraft.core.registries.BuiltInRegistries.ITEM.getKey(${parameter}.getItem()).toString().equals(${JSON.stringify(id)})`,
    )
    .join(" || ");
}
export function javaCondition(value: EntityCondition): string {
  if ("all" in value) return "(" + value.all.map(javaCondition).join(" && ") + ")";
  if ("any" in value) return "(" + value.any.map(javaCondition).join(" || ") + ")";
  if ("not" in value) return "!(" + javaCondition(value.not) + ")";
  if (value.test === "health") return "(getHealth() " + value.operator + " " + value.value + ")";
  const tests = {
    hasTarget: "(getTarget()!=null && getTarget().isAlive())",
    inWater: "isInWater()",
    daytime: "level().isDay()",
    onFire: "isOnFire()",
    onGround: "onGround()",
  };
  return value.value === false ? "!(" + tests[value.test] + ")" : tests[value.test];
}
function nativeGoal(b: EntityBehavior, navigation?: string) {
  const speed = "speedMultiplier" in b ? (b.speedMultiplier ?? 1) : 1;
  switch (b.kind) {
    case "custom":return `new RWCustomGoal(this,${JSON.stringify(b.id)})`;
    case "wander":
      if (navigation === "fly") return `new WaterAvoidingRandomFlyingGoal(this,${speed})`;
      if (navigation === "swim") return `new RandomSwimmingGoal(this,${speed},${b.interval ?? 40})`;
      return `new RandomStrollGoal(this,${speed},${b.interval ?? 120})`;
    case "lookAtPlayer":
      return `new LookAtPlayerGoal(this,Player.class,${f(b.distance ?? 8)},${f(b.probability ?? 0.02)})`;
    case "randomLook":
      return "new RandomLookAroundGoal(this)";
    case "float":
      return "new FloatGoal(this)";
    case "panic":
      return `new PanicGoal(this,${speed})`;
    case "avoid":
      return `new AvoidEntityGoal<LivingEntity>(this,LivingEntity.class,${f(b.distance)},${b.walkSpeed ?? 1},${b.sprintSpeed ?? 1.5},target->${targets(b.targets)})`;
    case "tempt":
      return `new TemptGoal(this,${speed},stack->${foodPredicate(b.items)},${b.scared ?? false})`;
    case "breed":
      return `new BreedGoal(this,${speed})`;
    case "followParent":
      return `new FollowParentGoal(this,${speed})`;
    case "meleeAttack":
      return `new MeleeAttackGoal(this,${speed},${b.trackTarget ?? true})`;
    case "rangedAttack":
      return `new RangedAttackGoal(this,${speed},${b.interval},${b.maxInterval??b.interval},${f(b.distance)})`;
    case "moveTowardsTarget":
      return `new MoveTowardsTargetGoal(this,${speed},${f(b.distance ?? 16)})`;
    case "leapAtTarget":
      return `new LeapAtTargetGoal(this,${f(b.height ?? 0.4)})`;
    case "fleeSun":
      return `new FleeSunGoal(this,${speed})`;
    case "openDoor":
      return `new OpenDoorGoal(this,${b.closeAfter ?? true})`;
    case "lookAtTarget":
      return `new RWLookAtTargetGoal(this,${f(b.distance ?? 16)})`;
    case "summon":
      return `new RWSummonGoal(this,${JSON.stringify(b.entity)},${b.count ?? 1},${b.radius ?? 2},${b.range ?? 16},${b.castTicks ?? 20},${b.cooldownTicks},${b.cap ?? 8},${b.capRadius ?? 16})`;
    case "nearestTarget":
      return `new net.minecraft.world.entity.ai.goal.target.NearestAttackableTargetGoal<LivingEntity>(this,LivingEntity.class,10,${b.mustSee ?? true},false,target->${targets(b.targets)})`;
    case "retaliate":
      return "new net.minecraft.world.entity.ai.goal.target.HurtByTargetGoal(this)";
  }
}
export function javaGoals(behaviors: EntityBehavior[], navigation?: string) {
  return behaviors
    .map((b) => {
      const goal = nativeGoal(b, navigation),
        when = condition(b);
      if (isTargetGoal(b))
        return when
          ? `rimeweaveGoal(${b.priority},new RWGoal(${goal},()->${javaCondition(when)},java.util.EnumSet.of(Goal.Flag.TARGET)),true);`
          : `rimeweaveGoal(${b.priority},${goal},true);`;
      const flags = controls(b)
        .map((flag) => "Goal.Flag." + flag.toUpperCase())
        .join(",");
      return `rimeweaveGoal(${b.priority},new RWGoal(${goal},()->${when ? javaCondition(when) : "true"},${flags ? `java.util.EnumSet.of(${flags})` : "java.util.EnumSet.noneOf(Goal.Flag.class)"}),false);`;
    })
    .join("\n");
}
const summonGoalSource = `
  private static final class RWSummonGoal extends Goal {
    private final Mob mob;
    private final String typeId;
    private final int count,castTicks,cooldown,cap;
    private final double radius,range,capRadius;
    private long nextCast;
    private int remaining;
    RWSummonGoal(Mob mob,String typeId,int count,double radius,double range,int castTicks,int cooldown,int cap,double capRadius){this.mob=mob;this.typeId=typeId;this.count=count;this.radius=radius;this.range=range;this.castTicks=castTicks;this.cooldown=cooldown;this.cap=cap;this.capRadius=capRadius;setFlags(java.util.EnumSet.of(Goal.Flag.MOVE,Goal.Flag.LOOK));}
    private boolean targetAvailable(){LivingEntity target=mob.getTarget();return target!=null&&target.isAlive()&&mob.distanceToSqr(target)<=range*range;}
    private int nearby(){return mob.level().getEntities(mob,mob.getBoundingBox().inflate(capRadius),e->net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString().equals(typeId)).size();}
    @Override public boolean canUse(){return mob.level().getGameTime()>=nextCast&&targetAvailable()&&nearby()<cap;}
    @Override public boolean canContinueToUse(){return remaining>0&&targetAvailable();}
    @Override public boolean requiresUpdateEveryTick(){return true;}
    @Override public void start(){remaining=castTicks;mob.getNavigation().stop();}
    @Override public void stop(){remaining=0;nextCast=mob.level().getGameTime()+cooldown;}
    @Override public void tick(){
      LivingEntity target=mob.getTarget();if(target!=null)mob.getLookControl().setLookAt(target,30,30);
      if(--remaining!=0||!(mob.level() instanceof net.minecraft.server.level.ServerLevel level))return;
      var type=EntityType.byString(typeId).orElseThrow();int limit=Math.min(count,Math.max(0,cap-nearby()));
      for(int i=0;i<limit;i++){double angle=2*Math.PI*i/count;Entity entity=type.create(level);if(entity==null)continue;entity.moveTo(mob.getX()+Math.cos(angle)*radius,mob.getY(),mob.getZ()+Math.sin(angle)*radius,mob.getYRot(),0);if(level.noCollision(entity))level.addFreshEntity(entity);}
    }
  }
`;
const lookAtTargetGoalSource = `
  private static final class RWLookAtTargetGoal extends Goal {
    private final Mob mob;
    private final float distance;
    RWLookAtTargetGoal(Mob mob,float distance){this.mob=mob;this.distance=distance;setFlags(java.util.EnumSet.of(Goal.Flag.LOOK));}
    @Override public boolean canUse(){LivingEntity target=mob.getTarget();return target!=null&&target.isAlive()&&mob.distanceToSqr(target)<=distance*distance;}
    @Override public boolean canContinueToUse(){return canUse();}
    @Override public boolean requiresUpdateEveryTick(){return true;}
    @Override public void tick(){if(canUse())mob.getLookControl().setLookAt(mob.getTarget(),30,30);}
  }
`;

export function javaGoalExtras(behaviors: readonly EntityBehavior[],namespace:string) {
  return [
    behaviors.some((goal) => goal.kind === "summon") ? summonGoalSource : "",
    behaviors.some((goal) => goal.kind === "lookAtTarget") ? lookAtTargetGoalSource : "",
    behaviors.some(goal=>goal.kind==="custom")?`private static final class RWCustomGoal extends Goal {
      final Mob mob;final String id;
      RWCustomGoal(Mob mob,String id){this.mob=mob;this.id=id;}
      private boolean call(String phase){return rimeweave.mod_${namespace}.GameEvents.scriptGoal(mob,id,phase);}
      @Override public boolean canUse(){return call("canStart");}
      @Override public boolean canContinueToUse(){return call("canContinue");}
      @Override public boolean requiresUpdateEveryTick(){return true;}
      @Override public void start(){call("start");}
      @Override public void tick(){call("tick");}
      @Override public void stop(){call("stop");}
    }`:"",
  ].join("\n");
}

/** A native GoalSelector still chooses and preempts goals. The wrapper gates eligibility only. */
export const javaGoalWrapper = `
  private static final class RWGoal extends Goal {
    private final Goal delegate;
    private final java.util.function.BooleanSupplier condition;
    RWGoal(Goal delegate,java.util.function.BooleanSupplier condition,java.util.EnumSet<Goal.Flag> controls){
      this.delegate=delegate;this.condition=condition;controls.addAll(delegate.getFlags());setFlags(controls);
    }
    @Override public boolean canUse(){return condition.getAsBoolean() && delegate.canUse();}
    @Override public boolean canContinueToUse(){return condition.getAsBoolean() && delegate.canContinueToUse();}
    @Override public boolean isInterruptable(){return delegate.isInterruptable();}
    @Override public boolean requiresUpdateEveryTick(){return delegate.requiresUpdateEveryTick();}
    @Override public void start(){delegate.start();}
    @Override public void stop(){delegate.stop();}
    @Override public void tick(){delegate.tick();}
  }
`;
