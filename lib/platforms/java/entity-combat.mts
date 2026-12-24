import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import { explosionSource } from "./explosion.mts";
import { waveSource } from "./entity-wave.mts";

// Native server-side behaviors. Configuration never contains executable code.
function resource(id: string) {
  if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) throw Error("Invalid entity resource " + id);
  return JSON.stringify(id);
}
function number(n: number) {
  if (!Number.isFinite(n) || n < 0) throw Error("Invalid entity attribute " + n);
  return n;
}
function integer(n: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > 2147483647) throw Error("Invalid entity count " + n);
  return n;
}
export function javaCombat(e: EntityPlan) {
  const { variants, meleeEffect, swoop, proximityFuse: fuse, summons } = e.java ?? {};
  const init: string[] = [],
    fields: string[] = [],
    tick: string[] = [];
  const replacement = e.java?.fatalReplacement;
  if (e.java?.wave) tick.push(waveSource(e, resource, integer));
  if (e.java?.nightDespawn)
    tick.push('if(level.isDay()&&getTags().contains("rw_night_wave")){discard();return;}');
  const outfit = e.java?.equipment;
  if (outfit) {
    const drops = Object.entries(outfit.drops).map(([slot, p]) => {
      if (!["head", "chest", "legs", "feet", "mainhand", "offhand"].includes(slot))
        throw Error("Invalid armor slot " + slot);
      return `java.util.Map.entry(EquipmentSlot.${slot.toUpperCase()},${number(p)}f)`;
    });
    tick.push(`if(tickCount==1&&addTag("rw_equipped")){
      var saved=getItemBySlot(EquipmentSlot.HEAD);
      var hand=getMainHandItem();
      equip(net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.LOOT_TABLE,net.minecraft.resources.ResourceLocation.parse(${resource(outfit.table)})),java.util.Map.ofEntries(${drops.join(",")}));
      if(!saved.isEmpty())setItemSlot(EquipmentSlot.HEAD,saved);
      if(!hand.isEmpty())setItemSlot(EquipmentSlot.MAINHAND,hand);
    }`);
  }
  if (e.java?.equipmentExperience) {
    const [min, max] = e.java.equipmentExperience;
    fields.push(`@Override protected int getBaseExperienceReward(){
      int worn=0;
      for(var stack:getAllSlots())if(!stack.isEmpty())worn++;
      return xpReward+worn*(${integer(min)}+random.nextInt(${integer(max - min + 1)}));
    }`);
  }
  const awake = e.java?.hurtReplacement;
  const profiles = e.java?.successorProfiles ?? [];
  // 原版实体标签随存档保留。普通召唤的同种生物不携带来源标签。
  const matches = (from: string) => `getTags().contains("rw_from_"+${resource(from)})`;
  if (profiles.some((p) => p.lootTable))
    fields.push(`@Override protected net.minecraft.resources.ResourceKey<net.minecraft.world.level.storage.loot.LootTable> getDefaultLootTable(){
      ${profiles.map((p) => (p.lootTable ? `if(${matches(p.from)})return net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.LOOT_TABLE,net.minecraft.resources.ResourceLocation.parse(${resource(p.lootTable)}));` : "")).join("")}
      return super.getDefaultLootTable();
    }`);
  if (profiles.some((p) => p.experience !== undefined))
    fields.push(`@Override protected int getBaseExperienceReward(){
      ${profiles.map((p) => (p.experience === undefined ? "" : `if(${matches(p.from)})return ${integer(p.experience)};`)).join("")}
      return super.getBaseExperienceReward();
    }`);
  for (const p of profiles) {
    const conditions = [];
    if (p.lifetime !== undefined) conditions.push(`tickCount>=${integer(p.lifetime)}`);
    if (p.despawnAtDay) conditions.push("level.isDay()");
    if (conditions.length)
      tick.push(`if(${matches(p.from)}&&(${conditions.join("||")})){discard();return;}`);
  }
  const spawns = e.java?.deathSpawns ?? [];
  const arrivals = e.java?.arrivalSpawns ?? [];
  const cleanup = e.java?.removeOnDeath;
  const delay = e.java?.transitionDelay;
  const protection = e.java?.spawnProtection;
  if (protection)
    init.push(
      `addEffect(new net.minecraft.world.effect.MobEffectInstance(net.minecraft.world.effect.MobEffects.DAMAGE_RESISTANCE,${integer(protection)},5,false,false));`,
    );
  if (e.java?.spawnSlowness)
    init.push(
      `addEffect(new net.minecraft.world.effect.MobEffectInstance(net.minecraft.world.effect.MobEffects.MOVEMENT_SLOWDOWN,${integer(e.java.spawnSlowness)},50,false,false));`,
    );
  if (arrivals.length)
    tick.push(`if(!getTags().contains("rimeweave_arrived") && addTag("rimeweave_arrived")){
      ${arrivals.map((id) => `rwSuccessor(level,${resource(id)});`).join("")}
    }`);
  if (replacement || spawns.length || arrivals.length || cleanup || awake)
    fields.push(`private boolean rwDied;
    ${
      replacement && delay
        ? `@Override protected void tickDeath(){
      if(!level().isClientSide && ++deathTime>=${integer(delay)} && level() instanceof net.minecraft.server.level.ServerLevel server){
        rwSuccessor(server,${resource(replacement)});
        discard();
      }
    }`
        : ""
    }
    @Override public void die(net.minecraft.world.damagesource.DamageSource cause){
      if(rwDied||isRemoved())return;
      if(level() instanceof net.minecraft.server.level.ServerLevel server){
        rwDied=true;
        ${
          cleanup
            ? `server.getEntities(this,getBoundingBox().inflate(${number(cleanup.range)}),
          other->distanceToSqr(other)<=${number(cleanup.range ** 2)} &&
          net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(other.getType()).toString().equals(${resource(cleanup.id)}))
          .stream().min(java.util.Comparator.comparingDouble(other->distanceToSqr(other))).ifPresent(Entity::discard);`
            : ""
        }
        ${replacement && !delay ? `if(rwSuccessor(server,${resource(replacement)})){discard();return;}` : ""}
        ${spawns.map((id) => `rwSuccessor(server,${resource(id)});`).join("")}
      }
      ${replacement && delay ? "if(level().isClientSide)super.die(cause);" : "super.die(cause);"}
    }
    private boolean rwSuccessor(net.minecraft.server.level.ServerLevel server,String id){
      var type=EntityType.byString(id).orElse(null);
      Entity next=type==null?null:type.create(server);
      if(next==null)return false;
      next.addTag("rw_from_"+net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(getType()));
      next.moveTo(getX(),getY(),getZ(),getYRot(),getXRot());
      if(next instanceof Mob mob && getTarget()!=null && getTarget().isAlive())mob.setTarget(getTarget());
      return server.addFreshEntity(next);
    }`);
  for (const variantsOfKind of variants ?? []) {
    let total = 0;
    const branches = variantsOfKind.map((v) => {
      total += number(v.weight);
      const attributes: string[] = [];
      for (const [key, n] of [
        ["SCALE", v.scale],
        ["MOVEMENT_SPEED", v.movement],
        ["ATTACK_DAMAGE", v.damage],
      ] as const)
        if (n !== undefined)
          attributes.push(`getAttribute(Attributes.${key}).setBaseValue(${number(n)});`);
      if (v.health) {
        const [min, max] = v.health;
        attributes.push(
          `getAttribute(Attributes.MAX_HEALTH).setBaseValue(${integer(min)}+random.nextInt(${integer(max - min + 1)}));setHealth(getMaxHealth());`,
        );
      }
      return `if(roll<${number(total)}){${attributes.join("")}}`;
    });
    init.push(`{double roll=random.nextDouble()*${number(total)};${branches.join("else ")}}`);
  }
  if (meleeEffect)
    fields.push(`@Override public boolean doHurtTarget(Entity enemy){
    if(!super.doHurtTarget(enemy))return false;
    if(enemy instanceof LivingEntity victim){
      var effect=net.minecraft.core.registries.BuiltInRegistries.MOB_EFFECT.getHolder(net.minecraft.resources.ResourceLocation.parse(${resource(meleeEffect.id)}));
      effect.ifPresent(type->victim.addEffect(new net.minecraft.world.effect.MobEffectInstance(type,${integer(meleeEffect.ticks)},${integer(meleeEffect.amplifier)}),this));
    }
    return true;
  }`);
  if (swoop) {
    fields.push("private int rwNextDive;");
    const active = e.java?.swoopState ? `"${e.java.swoopState}".equals(rimeweaveState())&&` : "";
    tick.push(`if(${active}victim!=null&&victim.isAlive()){
      if(tickCount>=rwNextDive){
        getMoveControl().setWantedPosition(victim.getX(),victim.getY(0.5),victim.getZ(),1);
        if(getBoundingBox().inflate(0.4).intersects(victim.getBoundingBox())){
          doHurtTarget(victim);
          rwNextDive=tickCount+${integer(swoop[0])}+random.nextInt(${integer(swoop[1] - swoop[0] + 1)});
        }
      }else getMoveControl().setWantedPosition(victim.getX()+Math.cos(tickCount*0.1)*5,victim.getY()+5,victim.getZ()+Math.sin(tickCount*0.1)*5,0.5);
    }`);
  }
  for (const phase of e.java?.phaseSummons ?? []) {
    if (!Object.hasOwn(e.stateMachine?.states ?? {}, phase.state) || phase.period < 1)
      throw Error("Invalid summon phase " + e.id);
    const cues = phase.cues.map((cue) => {
      if (cue.tick >= phase.period) throw Error("Summon cue exceeds animation period");
      return `if(age==${integer(cue.tick)}){
        var type=EntityType.byString(${resource(cue.entity)}).orElse(null);
        var child=type==null?null:type.create(level);
        if(child!=null){
          child.moveTo(getX(),getY(),getZ(),getYRot(),getXRot());
          if(child instanceof Mob mob)mob.finalizeSpawn(level,level.getCurrentDifficultyAt(blockPosition()),MobSpawnType.EVENT,null);
          level.addFreshEntity(child);
        }
      }`;
    });
    tick.push(`if("${phase.state}".equals(rimeweaveState())){
      long age=rimeweaveStateAge()%${integer(phase.period)};
      ${cues.join("\n")}
    }`);
  }
  const roar = e.java?.phaseRoar;
  if (roar) {
    if (
      !e.stateMachine?.states[roar.state] ||
      !e.stateMachine?.states[roar.next] ||
      roar.attackAt < 1 ||
      roar.attackAt > roar.duration
    )
      throw Error("Invalid roar: " + e.id);
    fields.push("private int rwRoarAge;");
    tick.push(`if("${roar.state}".equals(rimeweaveState())){
      if(victim!=null||rwRoarAge>0){
        if(++rwRoarAge==${integer(roar.attackAt)})
          for(var target:level.getEntitiesOfClass(LivingEntity.class,getBoundingBox().inflate(${number(roar.radius)}))){
            if(target==this||target instanceof net.minecraft.world.entity.monster.Enemy||
              distanceToSqr(target)>${number(roar.radius ** 2)}||
              java.util.Set.of(${roar.excluded.map(resource).join(",")}).contains(net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(target.getType()).toString()))continue;
            target.hurt(damageSources().mobAttack(this),${number(roar.damage)}f);
            target.knockback(${number(roar.knockback)},getX()-target.getX(),getZ()-target.getZ());
          }
        if(rwRoarAge>=${integer(roar.duration)}){rwRoarAge=0;rimeweaveSetState("${roar.next}");}
      }
    }else rwRoarAge=0;`);
  }
  if (fuse) {
    fields.push("private int rwFuse;");
    const area = fuse.area;
    const burst = area
      ? `for(var nearby:level.getEntitiesOfClass(LivingEntity.class,getBoundingBox().inflate(${number(area.radius)}))){
      if(nearby!=this&&distanceToSqr(nearby)<=${number(area.radius ** 2)})nearby.hurt(damageSources().explosion(this,this),${number(area.damage)}f);
    }
    var fill=net.minecraft.core.registries.BuiltInRegistries.BLOCK.get(net.minecraft.resources.ResourceLocation.parse(${resource(area.block)}));
    for(var pos:net.minecraft.core.BlockPos.betweenClosed(net.minecraft.core.BlockPos.containing(getX()-${area.radius},getY()-${area.radius},getZ()-${area.radius}),net.minecraft.core.BlockPos.containing(getX()+${area.radius},getY()+${area.radius},getZ()+${area.radius})))
      if(level.isEmptyBlock(pos))level.setBlockAndUpdate(pos,fill.defaultBlockState());`
      : "";
    tick.push(`if(victim!=null&&victim.isAlive()&&hasLineOfSight(victim)&&distanceTo(victim)<=(rwFuse==0?${number(fuse.start)}:${number(fuse.stop)})){
      getNavigation().stop();
      if(++rwFuse>=${integer(fuse.ticks)}){${burst}${explosionSource(fuse.explosion)}discard();return;}
    }else rwFuse=Math.max(0,rwFuse-1);`);
  }
  if (summons?.length) {
    const state = e.java?.summonState;
    if (state && !Object.hasOwn(e.stateMachine?.states ?? {}, state))
      throw Error("Invalid summon state: " + e.id);
    const waves = (s: (typeof summons)[number]) =>
      [s, ...(s.followUp ?? [])]
        .map(
          (v) =>
            `new Wave(${integer(v.count)},${integer(v.lifetime ?? 0)},${number(v.size)},${integer(v.delay)},${integer(v.interval)},${v.shape === "line"},${!!v.target})`,
        )
        .join(",");
    const choices = summons.map(
      (s) =>
        `new Cast(${resource(s.entity)},${[s.weight, s.cooldown, s.cast, s.cap].map(integer).join(",")},${[s.min, s.max, s.capRadius].map(number).join(",")},new Wave[]{${waves(s)}})`,
    );
    fields.push(`private record Wave(int count,int life,double size,int delay,int interval,boolean line,boolean target){}
    private record Cast(String id,int weight,int cooldown,int cast,int cap,double min,double max,double capRadius,Wave[] waves){}
    private static final Cast[] SPELLS={${choices.join(",")}};
    private final java.util.Map<Entity,Integer> rwSummoned=new java.util.HashMap<>();
    private Cast rwCast;
    private int rwNextCast,rwIndex,rwWave;
    private int rwCount(Cast spell){
      return level().getEntities(this,getBoundingBox().inflate(spell.capRadius),other->net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(other.getType()).toString().equals(spell.id)).size();
    }
    private void rwSummon(net.minecraft.server.level.ServerLevel level,LivingEntity victim){
      rwSummoned.entrySet().removeIf(entry->{
        if(entry.getKey().isRemoved())return true;
        if(tickCount<entry.getValue())return false;
        entry.getKey().discard();return true;
      });
      ${state ? `if(!"${state}".equals(rimeweaveState())){rwCast=null;rwNextCast=0;return;}` : ""}
      if(tickCount<rwNextCast)return;
      if(!isAlive()||victim==null||!victim.isAlive()${protection ? `||tickCount<${integer(protection)}` : ""}){rwCast=null;return;}
      if(rwCast==null){
        double distance=distanceTo(victim);
        int total=0;
        for(Cast option:SPELLS)if(distance>=option.min&&distance<=option.max&&(option.cap==Integer.MAX_VALUE||rwCount(option)<option.cap)){
          total+=option.weight;
          if(random.nextInt(total)<option.weight)rwCast=option;
        }
        if(rwCast==null)return;
        rwNextCast=tickCount+rwCast.cast+rwCast.waves[0].delay;
        rwIndex=0;rwWave=0;
        return;
      }
      Cast s=rwCast;
      var type=EntityType.byString(s.id).orElse(null);
      Wave wave=s.waves[rwWave];
      if(type!=null)while(rwIndex<wave.count&&(s.cap==Integer.MAX_VALUE||rwCount(s)<s.cap)){
        Entity origin=wave.target?victim:this;
        double angle=wave.line?Math.atan2(victim.getZ()-getZ(),victim.getX()-getX()):2*Math.PI*rwIndex/wave.count;
        double radius=wave.line?wave.size*(rwIndex+1)/wave.count:wave.size;
        var child=type.create(level);
        if(child==null)break;
        child.moveTo(origin.getX()+Math.cos(angle)*radius,origin.getY(),origin.getZ()+Math.sin(angle)*radius,getYRot(),0);
        if(child instanceof net.minecraft.world.entity.projectile.EvokerFangs fangs)fangs.setOwner(this);
        if(level.noCollision(child)&&level.addFreshEntity(child)){
          if(wave.life>0)rwSummoned.put(child,tickCount+wave.life);
          if(child instanceof Mob mob)mob.setTarget(victim);
        }
        if(++rwIndex<wave.count&&wave.interval>0){rwNextCast=tickCount+wave.interval;return;}
      }
      if(++rwWave<s.waves.length){rwIndex=0;rwNextCast=tickCount+s.waves[rwWave].delay;return;}
      rwNextCast=tickCount+s.cooldown;
      rwCast=null;
    }`);
    tick.push("rwSummon(level,victim);");
  }
  return {
    hurt: awake
      ? `if(damage>0 && isAlive() && !isInvulnerableTo(source) && level() instanceof net.minecraft.server.level.ServerLevel server && rwSuccessor(server,${resource(awake)})){discard();return true;}`
      : "",
    init: init.join(""),
    fields: fields.join("\n"),
    tick: tick.length
      ? `if(level() instanceof net.minecraft.server.level.ServerLevel level&&isAlive()&&!isRemoved()){var victim=getTarget();${tick.join("\n")}}`
      : "",
  };
}
