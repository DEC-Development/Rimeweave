import type { Config } from "../../../project/types.mts";
import type { loadVisuals, ModelBone } from "../../../compiler/entities/visuals.mts";
import { javaFloats as floats, javaRotation as radians, type javaAnimation } from "./entity-animation.mts";

export function modelEffects(
  c: Config,
  plan: ReturnType<typeof loadVisuals>,
  names: ReadonlyMap<string, number>,
  animation: ReturnType<typeof javaAnimation>,
) {
  const bones = plan.geometry.bones;
  const locatorSteps = Array.from(plan.locators.entries(), ([name, locator]) => {
    const chain: ModelBone[] = [];
    let current: ModelBone | undefined = bones[names.get(locator.bone)!];
    while (current) {
      chain.unshift(current);
      current = current.parent ? bones[names.get(current.parent)!] : undefined;
    }
    const offset = [locator.offset[0] / 16, -locator.offset[1] / 16, locator.offset[2] / 16];
    return `case ${JSON.stringify(name)} -> {${chain.map((b) => `part${names.get(b.name)}.translateAndRotate(stack);`).join("")}stack.translate(${floats(offset)});stack.mulPose(new org.joml.Quaternionf().rotationZYX(${floats(radians(locator.rotation).reverse())}));}`;
  });
  const hasEffects = animation.effects.length > 0 || animation.attachments.length > 0;
  const attachmentsSource = animation.attachments.length
    ? `
  private final java.util.WeakHashMap<T,java.util.Map<Integer,rimeweave.mod_${c.id}.ParticleClient.Attachment>> attachedByEntity=new java.util.WeakHashMap<>();
  private void syncAttachments(T entity,ClientLevel level,PoseStack transform,double x,double y,double z){
    var current=attachedByEntity.get(entity);
    if(current!=null){current.entrySet().removeIf(entry->{if(activeAttachments.stream().noneMatch(cue->cue.id()==entry.getKey())||!entry.getValue().isAlive()){entry.getValue().close();return true;}return false;});}
    if(activeAttachments.isEmpty()){if(current!=null&&current.isEmpty())attachedByEntity.remove(entity);return;}
    if(current==null)current=attachedByEntity.computeIfAbsent(entity,key->new java.util.HashMap<>());
    for(AttachedCue cue:activeAttachments){org.joml.Matrix4f basis=renderOriginInverse.mul(locatorTransform(transform,cue.locator()),new org.joml.Matrix4f());org.joml.Vector3f relative=basis.transformPosition(0,0,0,new org.joml.Vector3f());var origin=new net.minecraft.world.phys.Vec3(x+relative.x,y+relative.y,z+relative.z);
      var attached=current.get(cue.id());if(attached!=null){attached.update(origin,basis);continue;}
      var type=net.minecraft.core.registries.BuiltInRegistries.PARTICLE_TYPE.get(ResourceLocation.parse(cue.particle()));if(type instanceof rimeweave.mod_${c.id}.ParticleEffectType particle)current.put(cue.id(),rimeweave.mod_${c.id}.ParticleClient.attach(particle.options("{}"),level,origin,basis,cue.local()));
    }
  }`
    : "";
  const effectSource = hasEffects
    ? `
  private final org.joml.Matrix4f renderOriginInverse=new org.joml.Matrix4f();
  ${attachmentsSource}
  private void emitEffects(T entity,PoseStack transform,float partial){if(!(entity.level() instanceof ClientLevel level))return;double x=Mth.lerp(partial,entity.xOld,entity.getX()),y=Mth.lerp(partial,entity.yOld,entity.getY()),z=Mth.lerp(partial,entity.zOld,entity.getZ());
    ${animation.attachments.length ? "syncAttachments(entity,level,transform,x,y,z);" : ""}
    for(Cue cue:pending){org.joml.Vector3f position=cue.locator()==null?new org.joml.Vector3f(0,(float)entity.getBbHeight()*0.5f,0):renderOriginInverse.transformPosition(locator(transform,cue.locator()));double px=x+position.x,py=y+position.y,pz=z+position.z;
      ${animation.effects.some((effect) => "particle" in effect) ? `if(cue.particle()!=null){var type=net.minecraft.core.registries.BuiltInRegistries.PARTICLE_TYPE.get(ResourceLocation.parse(cue.particle()));if(type instanceof rimeweave.mod_${c.id}.ParticleEffectType particle)level.addParticle(particle.options("{}"),px,py,pz,0,0,0);}` : ""}
      ${animation.effects.some((effect) => "sound" in effect) ? `if(cue.sound()!=null){var sound=net.minecraft.core.registries.BuiltInRegistries.SOUND_EVENT.get(ResourceLocation.parse(cue.sound()));if(sound!=null)level.playLocalSound(px,py,pz,sound,net.minecraft.sounds.SoundSource.NEUTRAL,1,1,false);}` : ""}
    }pending.clear();
  }`
    : "";
  return { locatorSteps, hasEffects, effectSource };
}
