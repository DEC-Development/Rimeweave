import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import { projectAssets } from "../../../project/assets.mts";
import type { Config } from "../../../project/types.mts";
import { javaFloat as f, javaFloats as floats } from "./entity-animation.mts";
import { javaEntityTexture } from "./entity-source.mts";

// These two textures use the legacy atlas. The 1.21.1 bat and vex layers use
// a different 32×32 layout, so bake compatible parts for their 64×64 skins.
const legacyLayerMeshes: Readonly<Record<string, string>> = {
  BAT: `
    var head=part(root,"head",0,0,-3,-3,-3,6,6,6,0,11,0);
    part(head,"right_ear",24,0,-4,-6,-2,3,4,1,0,0,0);
    part(head,"left_ear",24,0,1,-6,-2,3,4,1,0,0,0);
    var body=part(root,"body",0,16,-3,0,-3,6,12,6,0,12,0);
    part(body,"feet",0,34,-3,11,-4,6,4,1,0,0,0);
    var right=part(body,"right_wing",42,0,-10,0,0,10,16,1,-3,0,0);
    part(right,"right_wing_tip",24,16,-8,0,0,8,12,1,-10,0,0);
    var left=part(body,"left_wing",42,0,0,0,0,10,16,1,3,0,0);
    part(left,"left_wing_tip",24,16,0,0,0,8,12,1,10,0,0);`,
  VEX: `
    part(root,"head",0,0,-4,-8,-4,8,8,8,0,3,0);
    var body=part(root,"body",16,16,-4,0,-2,8,12,4,0,3,0);
    part(body,"right_arm",40,16,-3,-2,-2,4,12,4,-5,2,0);
    part(body,"left_arm",40,16,-1,-2,-2,4,12,4,5,2,0);
    part(body,"robe",32,0,-3,0,-2,6,10,4,0,11,0);
    part(body,"right_wing",0,32,-10,0,0,10,16,1,-2,1,2);
    part(body,"left_wing",0,32,0,0,0,10,16,1,2,1,2);`,
};

const nativeLayerPoses: Readonly<Record<string, string>> = {
  BAT: `
    ModelPart body=root.getChild("body");
    body.xRot=0.65f+Mth.cos(age*0.25f)*0.12f;
    body.y+=Mth.sin(age*0.25f)*0.8f;
    float flap=Mth.cos(age*1.3f)*0.8f;
    ModelPart right=body.getChild("right_wing"),left=body.getChild("left_wing");
    right.yRot=flap;left.yRot=-flap;
    right.getChild("right_wing_tip").yRot=flap*0.5f;
    left.getChild("left_wing_tip").yRot=-flap*0.5f;`,
  VEX: `
    ModelPart body=root.getChild("body");
    body.xRot=0.12f+amount*0.35f;
    body.getChild("robe").xRot=0.2f+Mth.sin(age*0.2f)*0.08f;
    float flap=0.55f+Mth.cos(age*0.8f)*0.4f;
    ModelPart right=body.getChild("right_wing"),left=body.getChild("left_wing");
    right.yRot=flap;left.yRot=-flap;
    right.zRot=0.25f;left.zRot=-0.25f;
    float attack=entity.getAttackAnim(age-entity.tickCount);
    body.getChild("right_arm").xRot=-0.15f-Mth.sin(attack*Mth.PI)*1.6f;
    body.getChild("left_arm").xRot=-0.15f+Mth.sin(age*0.12f)*0.08f;`,
  IRON_GOLEM: `
    float step=Mth.triangleWave(swing,13f)*amount;
    root.getChild("right_leg").xRot=-1.5f*step;
    root.getChild("left_leg").xRot=1.5f*step;
    float attack=entity.getAttackAnim(age-entity.tickCount);
    float lift=Mth.sin(attack*Mth.PI)*2.2f;
    root.getChild("right_arm").xRot=-0.2f+1.5f*step-lift;
    root.getChild("left_arm").xRot=-0.2f-1.5f*step-lift;`,
};

export function modelScale(entity: EntityPlan) {
  const scale = entity.appearance?.scale ?? 1;
  if (!Number.isFinite(scale) || scale <= 0) throw Error("Invalid model scale: " + entity.id);
  const hidden = entity.appearance?.layer === "invisible";
  return {
    shadow: hidden ? "0f" : f(0.5 * scale),
    method: entity.rideable?.taming ?
      `@Override protected void scale(T entity,PoseStack stack,float partial){float size=entity.getAgeScale()*${f(scale)};stack.scale(size,size,size);}` :
      hidden || scale === 1 ? "" :
      `@Override protected void scale(T entity,PoseStack stack,float partial){stack.scale(${floats([scale, scale, scale])});}`,
  };
}

export function nativeLayerModel(entity: EntityPlan, index: number, layer: string) {
  const clazz = `VanillaLayerModel${index}`;
  const scale = modelScale(entity);
  const mesh = legacyLayerMeshes[layer];
  const pose = nativeLayerPoses[layer];
  const baked = `ctx.bakeLayer(ModelLayers.${layer})`;
  const model = mesh ? `new ${clazz}<T>(legacyMesh())` : {
    BLAZE: `new BlazeModel<T>(${baked})`,
    SPIDER: `new SpiderModel<T>(${baked})`,
    CHICKEN: `new ChickenModel<T>(${baked}){
      @Override public void setupAnim(T entity,float swing,float amount,float age,float yaw,float pitch){
        float flap=entity.onGround()?0f:(Mth.sin(age*1.4f)+1f)*0.65f;
        super.setupAnim(entity,swing,amount,flap,yaw,pitch);
      }
    }`,
    IRON_GOLEM: `new ${clazz}<T>(${baked})`,
  }[layer];
  if (!model) throw Error("Missing native layer animation: " + layer);
  return { clazz, source: `import net.minecraft.client.model.*;
import net.minecraft.client.model.geom.*;
import net.minecraft.client.model.geom.builders.*;
import net.minecraft.client.renderer.entity.*;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.util.Mth;
import net.minecraft.world.entity.Mob;
import com.mojang.blaze3d.vertex.PoseStack;
public final class ${clazz}<T extends Mob>${pose ? ` extends HierarchicalModel<T>{
  private final ModelPart root;
  private ${clazz}(ModelPart root){this.root=root;}
  @Override public ModelPart root(){return root;}
  @Override public void setupAnim(T entity,float swing,float amount,float age,float yaw,float pitch){
    root.getAllParts().forEach(ModelPart::resetPose);
    ModelPart head=root.getChild("head");
    head.yRot=yaw*Mth.DEG_TO_RAD;
    head.xRot=pitch*Mth.DEG_TO_RAD;
    ${pose}
  }
  ${mesh ? `private static ModelPart legacyMesh(){
    MeshDefinition mesh=new MeshDefinition();
    PartDefinition root=mesh.getRoot();
    ${mesh}
    return LayerDefinition.create(mesh,64,64).bakeRoot();
  }
  private static PartDefinition part(PartDefinition parent,String name,int u,int v,
    float x,float y,float z,float width,float height,float depth,float pivotX,float pivotY,float pivotZ){
    return parent.addOrReplaceChild(name,CubeListBuilder.create().texOffs(u,v).mirror(name.startsWith("left_"))
      .addBox(x,y,z,width,height,depth),PartPose.offset(pivotX,pivotY,pivotZ));
  }` : ""}` : "{"}
  public static <T extends Mob> MobRenderer<T,EntityModel<T>> renderer(EntityRendererProvider.Context ctx,
    java.util.function.Function<T,String> state,java.util.function.ToLongFunction<T> age,
    java.util.function.BiFunction<T,String,String> action,java.util.function.ToLongBiFunction<T,String> elapsed,ResourceLocation texture){
    return new MobRenderer<T,EntityModel<T>>(ctx,${model},${scale.shadow}){
      @Override public ResourceLocation getTextureLocation(T entity){return texture;}
      ${scale.method}
    };
  }
}` };
}

function usesLegacyZombieSkin(c: Config, entity: EntityPlan, layer: string) {
  if (layer !== "HUSK" && layer !== "ZOMBIE") return false;
  const texture = javaEntityTexture(c, entity);
  if (!texture.startsWith(c.id + ":textures/") || texture.split("/").includes("..")) return false;
  const assets = projectAssets(c);
  if (!assets) return false;
  const file = join(assets.root, texture.slice(c.id.length + 1));
  if (!existsSync(file)) return false;
  const png = readFileSync(file);
  return png.length >= 24 && png.readUInt32BE(0) === 0x89504e47 &&
    png.readUInt32BE(16) === 64 && png.readUInt32BE(20) === 32;
}

export function vanillaLayerModel(c: Config, entity: EntityPlan, index: number, layer: string) {
  // Use the game's own geometry without casting a custom mob to a vanilla
  // subclass. The layer's named parts are optional (e.g. bats have wings).
  const clazz = "VanillaLayerModel" + index;
  const scale = modelScale(entity);
  const pet = entity.rideable?.taming;
  const textures = pet ? [
    ["SADDLED", pet.saddledTexture], ["TAME", pet.tameTexture], ["ANGRY", pet.angryTexture],
  ].filter(([, path]) => path).map(([name, path]) =>
    `private static final ResourceLocation ${name}=ResourceLocation.parse(${JSON.stringify(path)});`
  ).join("\n  ") : "";
  const skin = pet ? `
        ${pet.angryTexture ? "if(entity.isAggressive())return ANGRY;" : ""}
        if(entity instanceof net.minecraft.world.entity.Saddleable mount && mount.isSaddled())return SADDLED;
        ${pet.tameTexture ? "if(entity instanceof net.minecraft.world.entity.TamableAnimal pet && pet.isTame())return TAME;" : ""}
        ` : "";
  // Both vanilla zombie layers bake the same humanoid mesh at 64×64. Older
  // skins use the same texel offsets but normalize the V coordinate by 32.
  const root = layer === "invisible" ? "null" : usesLegacyZombieSkin(c, entity, layer)
    ? "LayerDefinition.create(HumanoidModel.createMesh(CubeDeformation.NONE,0f),64,32).bakeRoot()"
    : `ctx.bakeLayer(ModelLayers.${layer})`;
  return { clazz, source: `import com.mojang.blaze3d.vertex.*;
import net.minecraft.client.model.EntityModel;
import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.model.geom.*;
import net.minecraft.client.model.geom.builders.*;
import net.minecraft.client.renderer.entity.*;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.entity.Mob;
public final class ${clazz}<T extends Mob> extends EntityModel<T> {${textures ? `
  ${textures}` : ""}
  private final ModelPart root;
  private ${clazz}(ModelPart part){root=part;}
  private void swing(String name,float phase,float amplitude){
    if(root.hasChild(name))root.getChild(name).xRot+=(float)Math.cos(phase)*amplitude;
  }
  @Override public void setupAnim(T entity,float swing,float amount,float age,float yaw,float pitch){
    if(root==null)return;
    root.getAllParts().forEach(ModelPart::resetPose);
    if(root.hasChild("head")){
      ModelPart head=root.getChild("head");
      head.yRot+=(float)Math.toRadians(yaw);
      head.xRot+=(float)Math.toRadians(pitch);
    }
    float phase=swing*0.6662f;
    swing("right_leg",phase,1.4f*amount);swing("left_leg",phase,-1.4f*amount);
    swing("left_arm",phase,amount);swing("right_arm",phase,-amount);
    swing("right_front_leg",phase,-1.4f*amount);swing("left_front_leg",phase,1.4f*amount);
    swing("right_hind_leg",phase,1.4f*amount);swing("left_hind_leg",phase,-1.4f*amount);
  }
  @Override public void renderToBuffer(PoseStack stack,VertexConsumer vertices,int light,int overlay,int color){
    if(root!=null)root.render(stack,vertices,light,overlay,color);
  }
  public static <T extends Mob> MobRenderer<T,${clazz}<T>> renderer(EntityRendererProvider.Context ctx,
    java.util.function.Function<T,String> state,java.util.function.ToLongFunction<T> age,
    java.util.function.BiFunction<T,String,String> action,java.util.function.ToLongBiFunction<T,String> elapsed,ResourceLocation texture){
    return new MobRenderer<T,${clazz}<T>>(ctx,new ${clazz}<>(${root}),${scale.shadow}){
      @Override public ResourceLocation getTextureLocation(T entity){${skin}return texture;}
      ${scale.method}
    };
  }
}` };
}
