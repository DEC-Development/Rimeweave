import type { EntityBehavior } from "../../../../sdk/entity-ai.mts";

type Attack = Extract<EntityBehavior, { kind: "rangedAttack" }>;

// 原版射弹使用游戏自身的碰撞、点燃和爆炸规则。普通箭由射手持有，不能被捡回。
function launch(id: string, namespace: string) {
  const pkg = "net.minecraft.world.entity.projectile.";
  switch (id) {
    case "minecraft:arrow":
      return `var arrow=new ${pkg}Arrow(level(),this,new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.ARROW),null);
      arrow.pickup=${pkg}AbstractArrow.Pickup.DISALLOWED;
      arrow.shoot(delta.x,delta.y+distance*0.2,delta.z,1.6f,0);
      level().addFreshEntity(arrow);`;
    case "minecraft:snowball":
      return `var ball=new ${pkg}Snowball(level(),this);
      ball.shoot(delta.x,delta.y+distance*0.2,delta.z,1.6f,0);
      level().addFreshEntity(ball);`;
    case "minecraft:fireball":
    case "minecraft:small_fireball":
      return `var ball=new ${pkg}${id === "minecraft:fireball" ? "LargeFireball(level(),this,delta.normalize(),1)" : "SmallFireball(level(),this,delta.normalize())"};
      ball.setPos(getEyePosition().add(delta.normalize().scale(getBbWidth()*0.5+0.5)));
      level().addFreshEntity(ball);`;
    case "minecraft:tnt":
      // Java 没有 TNT 射弹。按引燃 TNT 的重力和空气阻力反推初速。
      return `var bomb=new net.minecraft.world.entity.item.PrimedTnt(level(),getX(),getEyeY(),getZ(),this);
      double flight=Math.max(6,Math.ceil(distance/0.8));
      double drag=(1-Math.pow(0.98,flight))/0.02;
      bomb.setDeltaMovement(delta.x/drag,(delta.y+2*(flight-0.98*drag))/drag,delta.z/drag);
      level().addFreshEntity(bomb);`;
    default:
      return `rimeweave.mod_${namespace}.ContentInit.launchAt(level(),this,target,"${id}");`;
  }
}

export function javaRangedAttack(
  namespace: string,
  base: Attack | undefined,
  states: { name: string; attack?: Attack }[],
) {
  const goals = states.length
    ? states.flatMap((s) => (s.attack ? [s.attack] : []))
    : base
      ? [base]
      : [];
  if (!goals.length) return "";
  const burst = goals.some((g) => (g.burstShots ?? 1) > 1);
  const property = (key: "burstShots" | "burstInterval" | "projectile") => {
    const value = (goal: Attack) => JSON.stringify(goal[key] ?? 1);
    return states.length
      ? `switch(rimeweaveState()){${states
          .filter((s) => s.attack)
          .map((s) => `case "${s.name}" -> ${value(s.attack!)};`)
          .join("")} default -> ${key === "projectile" ? "null" : "1"};}`
      : value(base!);
  };
  const ids = [...new Set(goals.map((g) => g.projectile))];
  // 同一轮连射只跟踪最初的目标。失去目标、切换阶段或死亡时取消剩余发射。
  return `
    private String rangedProjectile(){return ${property("projectile")};}
    @Override public void performRangedAttack(LivingEntity target,float power) {
      if(level().isClientSide||rangedProjectile()==null)return;
      ${
        burst
          ? `if(burstRemaining>0)return;
      burstRemaining=${property("burstShots")}-1;
      burstDelay=${property("burstInterval")};
      nextShot=tickCount+burstDelay;
      burstTarget=target.getUUID();
      burstState=rimeweaveState();`
          : ""
      }
      fireShot(target);
    }
    ${
      burst
        ? `private int nextShot,burstRemaining,burstDelay;
    private java.util.UUID burstTarget;
    private String burstState;
    @Override public void aiStep(){
      super.aiStep();
      if(level().isClientSide||burstRemaining==0)return;
      var target=getTarget();
      if(!isAlive()||target==null||!target.isAlive()||!target.getUUID().equals(burstTarget)
          ||!java.util.Objects.equals(burstState,rimeweaveState())){burstRemaining=0;return;}
      if(tickCount>=nextShot){
        burstRemaining--;
        nextShot=tickCount+burstDelay;
        fireShot(target);
      }
    }`
        : ""
    }
    private void fireShot(LivingEntity target){
      var delta=target.getBoundingBox().getCenter().subtract(getEyePosition());
      double distance=delta.horizontalDistance();
      switch(rangedProjectile()){
        ${ids.map((id) => `case "${id}" -> { ${launch(id, namespace)} }`).join("\n")}
      }
    }`;
}
