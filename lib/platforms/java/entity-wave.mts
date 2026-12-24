import type { EntityPlan } from "../../../sdk/entity-plan.mts";

// 标记只负责一次投放。落点选用已加载区块的高度图，避免在世界生成期间强制加载新区块。
export function waveSource(
  e: EntityPlan,
  resource: (v: string) => string,
  integer: (n: number) => number,
) {
  const wave = e.java?.wave;
  if (!wave) return "";
  let total = 0;
  const branches = wave.choices
    .map((choice) => {
      total += integer(choice.weight);
      const variants = choice.blockedBy.map(resource);
      const other = choice.fallback
        ? `if(!level.getEntities(this,getBoundingBox().inflate(${integer(choice.range)}),
     it->it.isAlive()&&distanceToSqr(it)<=${integer(choice.range ** 2)}&&java.util.List.of(${variants.join(",")}).contains(net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(it.getType()).toString())).isEmpty())
     id=${resource(choice.fallback)};`
        : "";
      let weight = 0;
      const held = choice.hands
        ?.map((entry) => {
          weight += integer(entry.weight);
          return `if(hand<${weight}){${entry.item ? `mob.setItemSlot(EquipmentSlot.MAINHAND,new net.minecraft.world.item.ItemStack(net.minecraft.core.registries.BuiltInRegistries.ITEM.get(net.minecraft.resources.ResourceLocation.parse(${resource(entry.item)})),${integer(entry.count)}));` : ""}}`;
        })
        .join("else ");
      return `if(roll<${total}){
     String id=${resource(choice.ids[0])};
     ${other}
     for(String typeId:java.util.List.of(id${choice.ids
       .slice(1)
       .map((s) => "," + resource(s))
       .join("")})){
       var type=EntityType.byString(typeId).orElse(null);
       if(type==null)continue;
       var child=type.create(level);
       if(!(child instanceof Mob mob))continue;
       mob.moveTo(getX(),getY(),getZ(),random.nextFloat()*360,0);
       mob.finalizeSpawn(level,level.getCurrentDifficultyAt(blockPosition()),MobSpawnType.EVENT,null);
       ${choice.untilDay ? 'mob.addTag("rw_night_wave");' : ""}
       ${choice.helmet ? `mob.setItemSlot(EquipmentSlot.HEAD,new net.minecraft.world.item.ItemStack(net.minecraft.core.registries.BuiltInRegistries.ITEM.get(net.minecraft.resources.ResourceLocation.parse(${resource(choice.helmet)}))));` : ""}
       ${held ? `int hand=random.nextInt(${weight});${held}` : ""}
       level.addFreshEntity(mob);
     }
   }`;
    })
    .join("else ");
  return `if(tickCount==1){
   for(int attempt=0;attempt<12;attempt++){
     double angle=2*Math.PI*random.nextDouble(),radius=16+16*random.nextDouble();
     var pos=net.minecraft.core.BlockPos.containing(getX()+radius*Math.cos(angle),getY(),getZ()+radius*Math.sin(angle));
     if(!level.hasChunkAt(pos)||!level.getWorldBorder().isWithinBounds(pos))continue;
     var floor=level.getHeightmapPos(net.minecraft.world.level.levelgen.Heightmap.Types.MOTION_BLOCKING_NO_LEAVES,pos);
     if(!level.getFluidState(floor.below()).isEmpty()||!level.getBlockState(floor.below()).isSolid())continue;
     moveTo(floor.getX()+0.5,floor.getY(),floor.getZ()+0.5,0,0);
     addTag("rw_wave_ready");
     break;
   }
 }
 if(tickCount>=${integer(wave.delay)}){
    if(getTags().contains("rw_wave_ready")&&!level.isDay()){
       int roll=random.nextInt(${integer(total)});
       ${branches}
    }
    discard();return;
 }`;
}
