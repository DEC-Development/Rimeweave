import type { Config } from "../../../project/types.mts";
import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type { ParticleAsset } from "../../../compiler/particles/assets.mts";
import { loadVisuals } from "../../../compiler/entities/visuals.mts";
import { javaAnimation } from "./entity-animation.mts";
import { modelScale } from "./vanilla-layer-model.mts";
import {
  javaMaterialPass,
  javaTint,
  javaUv,
  javaMaterialRuntime,
} from "./entity-render-material.mts";
import { modelGeometry } from "./model-geometry.mts";
import { baseMaterial, modelLayers } from "./model-layers.mts";
import { modelEffects } from "./model-effects.mts";

/** Shared native renderer. Geometry, animation clocks, layers and effect locators use the same bone transforms. */
export function sharedEntityModel(
  c: Config,
  entity: EntityPlan,
  index: number,
  particles: ParticleAsset[],
) {
  const client = entity.client!,
    plan = loadVisuals(c, entity),
    geometry = plan.geometry,
    bones = geometry.bones;
  const { texture_width: width, texture_height: height } = geometry.description;
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0)
    throw Error("Invalid entity texture size: " + entity.id);
  const base = baseMaterial(entity);
  const scale = modelScale(entity);
  const flash = entity.appearance?.flash === "tnt";
  const { names, source, fields, assignments, boneDraws, rootDraw } = modelGeometry(bones, width, height);
  const animation = javaAnimation(c, entity, names, plan.animations, plan.controllers, particles, plan.bones);
  const { visibility, layerFields, layerDraws } = modelLayers(c, entity, bones, names);
  const { locatorSteps, hasEffects, effectSource } = modelEffects(c, plan, names, animation);
  const clazz = `SharedEntityModel${index}`;
  return {
    clazz,
    source: `import com.mojang.blaze3d.vertex.*;
import net.minecraft.client.model.EntityModel;
import net.minecraft.client.model.geom.*;
import net.minecraft.client.model.geom.builders.*;
import net.minecraft.client.renderer.*;
import net.minecraft.client.renderer.entity.*;
import net.minecraft.client.renderer.entity.layers.RenderLayer;
import net.minecraft.client.renderer.texture.OverlayTexture;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.util.Mth;
import net.minecraft.world.entity.Mob;
public final class ${clazz}<T extends Mob> extends EntityModel<T>{
  private final ModelPart root;
  private final java.util.function.Function<T,String> behavior;
  private final java.util.function.ToLongFunction<T> behaviorAge;
  private final java.util.function.BiFunction<T,String,String> actionState;
  private final java.util.function.ToLongBiFunction<T,String> actionAge;
  private final boolean[] visible=new boolean[${bones.length}];
  private int baseColor=-1;
  private UV baseUv;
  private static final boolean[] BASE_MASK={${bones.map(() => "true").join(",")}};
  ${fields.join("\n")}${layerFields.join("\n")}
  public ${clazz}(java.util.function.Function<T,String> behavior,java.util.function.ToLongFunction<T> behaviorAge,java.util.function.BiFunction<T,String,String> actionState,java.util.function.ToLongBiFunction<T,String> actionAge){super(texture->${javaMaterialPass(base, "texture")});this.behavior=behavior;this.behaviorAge=behaviorAge;this.actionState=actionState;this.actionAge=actionAge;MeshDefinition mesh=new MeshDefinition();${source.join("\n")}root=LayerDefinition.create(mesh,${width},${height}).bakeRoot();${assignments.join("\n")}}
  @Override public void setupAnim(T entity,float limbSwing,float limbSwingAmount,float ageInTicks,float headYaw,float headPitch){root.getAllParts().forEach(ModelPart::resetPose);animate(entity,limbSwingAmount,ageInTicks);String behaviorState=behavior.apply(entity);boolean moving=limbSwingAmount>0.01f;float speed=Math.max(0,Math.min(1,limbSwingAmount)),visualAge=ageInTicks/20f;${visibility}baseColor=${javaTint(base, entity, c.id)};baseUv=${javaUv(client.render?.material?.uv, entity, c.id)};}
  @Override public void renderToBuffer(PoseStack stack,VertexConsumer consumer,int light,int overlay,int color){drawPass(stack,consumer,${base.emissive ? "LightTexture.FULL_BRIGHT" : "light"},overlay,multiply(color,baseColor),BASE_MASK,baseUv);}
  private void drawPass(PoseStack stack,VertexConsumer consumer,int light,int overlay,int color,boolean[] mask,UV uv){draw(stack,uv==null?consumer:new UVConsumer(consumer,uv),light,overlay,color,mask);}
  private void draw(PoseStack stack,VertexConsumer consumer,int light,int overlay,int color,boolean[] mask){${rootDraw}}
  ${boneDraws.join("\n")}
  private static void drawMesh(PoseStack stack,VertexConsumer consumer,float[] vertices,int light,int overlay,int color){PoseStack.Pose pose=stack.last();for(int i=0;i<vertices.length;i+=8){consumer.addVertex(pose,vertices[i],vertices[i+1],vertices[i+2]).setColor(color).setUv(vertices[i+3],vertices[i+4]).setOverlay(overlay).setLight(light).setNormal(pose,vertices[i+5],vertices[i+6],vertices[i+7]);}}
  private static int multiply(int a,int b){int result=0;for(int shift=0;shift<32;shift+=8)result|=(((a>>>shift)&255)*((b>>>shift)&255)/255)<<shift;return result;}
  private void renderLayers(T entity,float limbSwingAmount,float ageInTicks,PoseStack stack,MultiBufferSource buffers,int light){if(entity.isInvisible())return;boolean moving=limbSwingAmount>0.01f;String behaviorState=behavior.apply(entity);float speed=Math.max(0,Math.min(1,limbSwingAmount)),visualAge=ageInTicks/20f;${layerDraws.join("\n")}}
  ${javaMaterialRuntime}
  private org.joml.Matrix4f locatorTransform(PoseStack stack,String name){${locatorSteps.length ? `stack.pushPose();switch(name){${locatorSteps.join("\n")}default->throw new IllegalArgumentException("Unknown locator: "+name);}org.joml.Matrix4f matrix=new org.joml.Matrix4f(stack.last().pose());stack.popPose();return matrix;` : 'throw new IllegalArgumentException("Unknown locator: "+name);'}}
  private org.joml.Vector3f locator(PoseStack stack,String name){return locatorTransform(stack,name).transformPosition(0,0,0,new org.joml.Vector3f());}
  ${animation.source}
  ${effectSource}
  public static <T extends Mob> MobRenderer<T,${clazz}<T>> renderer(EntityRendererProvider.Context context,java.util.function.Function<T,String> behavior,java.util.function.ToLongFunction<T> behaviorAge,java.util.function.BiFunction<T,String,String> actionState,java.util.function.ToLongBiFunction<T,String> actionAge,ResourceLocation texture){return new MobRenderer<T,${clazz}<T>>(context,new ${clazz}<>(behavior,behaviorAge,actionState,actionAge),${scale.shadow}){
    ${layerDraws.length || hasEffects ? `{addLayer(new RenderLayer<T,${clazz}<T>>(this){@Override public void render(PoseStack stack,MultiBufferSource buffers,int light,T entity,float limbSwing,float limbSwingAmount,float partial,float age,float headYaw,float headPitch){${layerDraws.length ? `getParentModel().renderLayers(entity,limbSwingAmount,age,stack,buffers,light);` : ""}${hasEffects ? `getParentModel().emitEffects(entity,stack,partial);` : ""}}});}` : ""}
    @Override public ResourceLocation getTextureLocation(T entity){return texture;}${scale.method ? `
    ${scale.method}` : ""}${flash ? `
    @Override protected float getWhiteOverlayProgress(T entity,float partial){return entity.tickCount/5%2==0?1f:0f;}` : ""}
    @Override protected void setupRotations(T entity,PoseStack stack,float bob,float bodyYaw,float partial,float scale){super.setupRotations(entity,stack,bob,${flash ? "0f" : "entity.isNoAi()?Mth.rotLerp(partial,entity.yRotO,entity.getYRot()):bodyYaw"},partial,scale);}
    ${hasEffects ? `@Override public void render(T entity,float yaw,float partial,PoseStack stack,MultiBufferSource buffers,int light){getModel().renderOriginInverse.set(stack.last().pose()).invert();super.render(entity,yaw,partial,stack,buffers,light);}` : ""}
  };}
}`,
  };
}
