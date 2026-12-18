import type { EntityBehavior, EntityCondition, TargetFamily } from "../../../sdk/entity-ai.mts";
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
};
const f = (number: number) => String(number) + "f";
function targets(values: readonly TargetFamily[]) {
  return values.map((value) => "target instanceof " + families[value]).join(" || ");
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
function nativeGoal(b: EntityBehavior,navigation?:string) {
  const speed = "speedMultiplier" in b ? (b.speedMultiplier ?? 1) : 1;
  switch (b.kind) {
    case "wander":
      if(navigation==="fly")return `new WaterAvoidingRandomFlyingGoal(this,${speed})`;
      if(navigation==="swim")return `new RandomSwimmingGoal(this,${speed},${b.interval??40})`;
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
    case "rangedAttack":return `new RangedAttackGoal(this,${speed},${b.interval},${f(b.distance)})`;
    case "moveTowardsTarget":
      return `new MoveTowardsTargetGoal(this,${speed},${f(b.distance ?? 16)})`;
    case "nearestTarget":
      return `new net.minecraft.world.entity.ai.goal.target.NearestAttackableTargetGoal<LivingEntity>(this,LivingEntity.class,10,${b.mustSee ?? true},false,target->${targets(b.targets)})`;
    case "retaliate":
      return "new net.minecraft.world.entity.ai.goal.target.HurtByTargetGoal(this)";
  }
}
export function javaGoals(behaviors: EntityBehavior[],navigation?:string) {
  return behaviors
    .map((b) => {
      const goal = nativeGoal(b,navigation),
        when = condition(b);
      if (isTargetGoal(b))
        return when
          ? `rimeweaveGoal(${b.priority},new RWGoal(${goal},()->${javaCondition(when)},java.util.EnumSet.of(Goal.Flag.TARGET)),true);`
          : `rimeweaveGoal(${b.priority},${goal},true);`;
      const flags = controls(b)
        .map((flag) => "Goal.Flag." + flag.toUpperCase())
        .join(",");
      return `rimeweaveGoal(${b.priority},new RWGoal(${goal},()->${when ? javaCondition(when) : "true"},java.util.EnumSet.of(${flags})),false);`;
    })
    .join("\n");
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
