import type { EntityPlan } from "../../../../sdk/entity-plan.mts";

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
export function javaCombat(e: EntityPlan, namespace: string) {
  const { variants } = e;
  const init: string[] = [],
    fields: string[] = [],
    tick: string[] = [];
  const replacement = e.transform?.on === "fatalDamage" ? e.transform.into : undefined;
  const outfit = e.equipment;
  if (outfit) {
    const drops = Object.entries(outfit.drops).map(([slot, p]) => {
      if (!["head", "chest", "legs", "feet", "mainhand", "offhand"].includes(slot))
        throw Error("Invalid armor slot " + slot);
      return `java.util.Map.entry(EquipmentSlot.${slot.toUpperCase()},${number(p)}f)`;
    });
    tick.push(`if(tickCount==1&&addTag("rw_equipped")){
      var saved=getItemBySlot(EquipmentSlot.HEAD);
      var hand=getMainHandItem();
      equip(net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.LOOT_TABLE,net.minecraft.resources.ResourceLocation.parse(${resource(namespace + ":rimeweave/" + outfit.table.id)})),java.util.Map.ofEntries(${drops.join(",")}));
      if(!saved.isEmpty())setItemSlot(EquipmentSlot.HEAD,saved);
      if(!hand.isEmpty())setItemSlot(EquipmentSlot.MAINHAND,hand);
    }`);
  }
  if (e.equipmentExperience) {
    const [min, max] = e.equipmentExperience;
    fields.push(`@Override protected int getBaseExperienceReward(){
      int worn=0;
      for(var stack:getAllSlots())if(!stack.isEmpty())worn++;
      return xpReward+worn*(${integer(min)}+random.nextInt(${integer(max - min + 1)}));
    }`);
  }
  const awake = e.transform?.on === "hurt" ? e.transform.into : undefined;
  const delay = e.transform?.delayTicks;
  if (replacement || awake)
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
        ${replacement && !delay ? `if(rwSuccessor(server,${resource(replacement)})){discard();return;}` : ""}
      }
      ${replacement && delay ? "if(level().isClientSide)super.die(cause);" : "super.die(cause);"}
    }
    private boolean rwSuccessor(net.minecraft.server.level.ServerLevel server,String id){
      var type=EntityType.byString(id).orElse(null);
      Entity next=type==null?null:type.create(server);
      if(next==null)return false;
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
        if (n !== undefined) {
          if (key === "SCALE" && e.rideable?.taming && n < 1)
            attributes.push(`if(!level.isClientSide)setAge(-${integer(e.rideable.taming.growthTicks)});`);
          else attributes.push(`getAttribute(Attributes.${key}).setBaseValue(${number(n)});`);
        }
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
  return {
    hurt: awake
      ? `if(damage>0 && isAlive() && !isInvulnerableTo(source) && level() instanceof net.minecraft.server.level.ServerLevel server && rwSuccessor(server,${resource(awake)})){discard();return true;}`
      : "",
    init: init.join(""),
    fields: fields.join("\n"),
    tick: tick.length
      ? `if(level() instanceof net.minecraft.server.level.ServerLevel level&&isAlive()&&!isRemoved()){${tick.join("\n")}}`
      : "",
  };
}
