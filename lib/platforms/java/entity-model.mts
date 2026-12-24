import { prepareVisualEntity } from "../../compiler/entities/legacy-client.mts";
import type { Config } from "../../project/types.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { VisualVector } from "../../../sdk/entity-visuals.mts";
import type { ParticleAsset } from "../../compiler/particles/assets.mts";
import {
  hasTypedVisuals,
  loadVisuals,
  layers,
  material,
  vector,
  zero,
  type ModelBone,
  type ModelCube,
  type FaceName,
} from "../../compiler/entities/visuals.mts";
import { visualCondition } from "../../compiler/entities/visual-condition.mts";
import {
  javaMaterialPass,
  javaTint,
  javaUv,
  javaMaterialRuntime,
} from "./entity-render-material.mts";
import {
  javaAnimation,
  javaFloat as f,
  javaFloats as floats,
  javaRotation as radians,
} from "./entity-animation.mts";

const faces: readonly FaceName[] = ["north", "south", "east", "west", "up", "down"];

/** Generate explicit UV quads for cubes exported with per-face textures. */
function faceMesh(
  cube: ModelCube,
  origin: number[],
  width: number,
  height: number,
  mirrored: boolean,
) {
  if (Array.isArray(cube.uv)) return undefined;
  const uv = cube.uv as Exclude<ModelCube["uv"], readonly number[]>;
  const inflate = cube.inflate ?? 0,
    [x0, y0, z0] = origin.map((n) => n - inflate),
    [x1, y1, z1] = origin.map((n, i) => n + cube.size[i] + inflate);
  const points: Record<FaceName, { vertices: number[][]; normal: number[]; size: number[] }> = {
    north: {
      vertices: [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
      ],
      normal: [0, 0, -1],
      size: [cube.size[0], cube.size[1]],
    },
    south: {
      vertices: [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      normal: [0, 0, 1],
      size: [cube.size[0], cube.size[1]],
    },
    east: {
      vertices: [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
      ],
      normal: [1, 0, 0],
      size: [cube.size[2], cube.size[1]],
    },
    west: {
      vertices: [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      normal: [-1, 0, 0],
      size: [cube.size[2], cube.size[1]],
    },
    up: {
      vertices: [
        [x1, y0, z1],
        [x0, y0, z1],
        [x0, y0, z0],
        [x1, y0, z0],
      ],
      normal: [0, -1, 0],
      size: [cube.size[0], cube.size[2]],
    },
    down: {
      vertices: [
        [x1, y1, z0],
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
      ],
      normal: [0, 1, 0],
      size: [cube.size[0], cube.size[2]],
    },
  };
  const values: number[] = [];
  for (const face of faces) {
    const info = uv[face];
    if (!info) continue;
    if (!vector(info.uv, 2) || (info.uv_size && !vector(info.uv_size, 2)) || info.material_instance)
      throw Error("Invalid or unsupported per-face model UV: " + face);
    const shape = points[face],
      size = info.uv_size ?? shape.size,
      u = info.uv[0] / width,
      v = info.uv[1] / height,
      u1 = (info.uv[0] + size[0]) / width,
      v1 = (info.uv[1] + size[1]) / height;
    const coordinates = mirrored
      ? [
          [u, v],
          [u1, v],
          [u1, v1],
          [u, v1],
        ]
      : [
          [u1, v],
          [u, v],
          [u, v1],
          [u1, v1],
        ];
    for (const [index, p] of shape.vertices.entries())
      values.push(...p.map((n) => n / 16), ...coordinates[index], ...shape.normal);
  }
  return values;
}

/** Shared native renderer. Geometry, animation clocks, layers and effect locators use the same bone transforms. */
export function javaEntityModel(
  c: Config,
  entity: EntityPlan,
  index: number,
  particles: ParticleAsset[] = [],
) {
  entity=prepareVisualEntity(c,entity);
  if (entity.appearance?.model === "layer") {
    const layer = entity.appearance.layer;
    if (!layer || !/^(?:[A-Z][A-Z0-9_]*|invisible)$/.test(layer))
      throw Error("Invalid Minecraft model layer: " + entity.id);
    // Use the game's own geometry without casting a custom mob to a vanilla
    // subclass. The layer's named parts are optional (e.g. bats have wings).
    const clazz = "VanillaLayerModel" + index;
    const root = layer === "invisible" ? "null" : "ctx.bakeLayer(ModelLayers." + layer + ")";
    return { clazz, source: `import com.mojang.blaze3d.vertex.*;
import net.minecraft.client.model.EntityModel;
import net.minecraft.client.model.geom.*;
import net.minecraft.client.renderer.entity.*;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.entity.Mob;
public final class ${clazz}<T extends Mob> extends EntityModel<T> {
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
    return new MobRenderer<T,${clazz}<T>>(ctx,new ${clazz}<>(${root}),${layer==="invisible"?"0f":"0.5f"}){
      @Override public ResourceLocation getTextureLocation(T entity){return texture;}
    };
  }
}` };
  }
  if (entity.appearance?.model === "pig") {
    if (entity.client?.animations || entity.client?.animate || hasTypedVisuals(entity))
      throw Error("Shared animation and materials require the geometry renderer: " + entity.id);
    return undefined;
  }
  const client = entity.client!,
    plan = loadVisuals(c, entity),
    geometry = plan.geometry,
    bones = geometry.bones;
  const { texture_width: width, texture_height: height } = geometry.description;
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0)
    throw Error("Invalid entity texture size: " + entity.id);
  if (
    ![
      "entity_alphatest",
      "entity_alphablend",
      "entity",
      "entity_alphatest_one_sided",
      undefined,
    ].includes(client.material)
  )
    throw Error("Unsupported Java entity material: " + client.material);
  if (client.renderController)
    throw Error("Use typed render layers for cross-platform render controllers: " + entity.id);
  const base = material(
    client.render?.material ??
      (client.material
        ? {
            blend:
              client.material === "entity_alphablend"
                ? "translucent"
                : client.material === "entity"
                  ? "opaque"
                  : "cutout",
            cull: client.material === "entity_alphatest_one_sided" || client.material === "entity",
          }
        : undefined),
  );
  const names = new Map(bones.map((bone, i) => [bone.name, i]));
  const source: string[] = [],
    done = new Set<string>(),
    visiting = new Set<string>(),
    fields: string[] = [],
    assignments: string[] = [],
    boneDraws: string[] = [];
  const path = (bone: ModelBone): string =>
    bone.parent
      ? `${path(bones[names.get(bone.parent)!])}.getChild(${JSON.stringify(bone.name)})`
      : `root.getChild(${JSON.stringify(bone.name)})`;
  function emit(bone: ModelBone) {
    if (done.has(bone.name)) return;
    if (visiting.has(bone.name)) throw Error("Cyclic entity bone hierarchy");
    visiting.add(bone.name);
    const parent = bone.parent ? bones[names.get(bone.parent)!] : undefined;
    if (bone.parent && !parent) throw Error("Missing entity parent: " + bone.parent);
    if (parent) emit(parent);
    const n = names.get(bone.name)!,
      pivot = bone.pivot ?? zero,
      rotation = bone.rotation ?? zero,
      basePivot = parent?.pivot ?? zero;
    if (!vector(pivot, 3) || !vector(rotation, 3))
      throw Error("Invalid bone transform: " + bone.name);
    const local = [
      pivot[0] - basePivot[0],
      (parent ? basePivot[1] : 24) - pivot[1],
      pivot[2] - basePivot[2],
    ];
    source.push(
      `PartDefinition bone${n}=${parent ? `bone${names.get(parent.name)}` : "mesh.getRoot()"}.addOrReplaceChild(${JSON.stringify(bone.name)},CubeListBuilder.create(),PartPose.offsetAndRotation(${floats([...local, ...radians(rotation)])}));`,
    );
    fields.push(`private final ModelPart part${n};`);
    assignments.push(`part${n}=${path(bone)};`);
    const draws: string[] = [];
    for (const [i, cube] of (bone.cubes ?? []).entries()) {
      if (
        !vector(cube.origin, 3) ||
        !vector(cube.size, 3) ||
        cube.size.some((v) => v < 0) ||
        !cube.uv
      )
        throw Error("Invalid model cube: " + bone.name);
      const p = cube.pivot ?? pivot,
        r = cube.rotation ?? zero;
      if (!vector(p, 3) || !vector(r, 3) || !Number.isFinite(cube.inflate ?? 0))
        throw Error("Invalid cube transform: " + bone.name);
      const pos = [p[0] - pivot[0], pivot[1] - p[1], p[2] - pivot[2]],
        o = [cube.origin[0] - p[0], p[1] - cube.origin[1] - cube.size[1], cube.origin[2] - p[2]],
        name = `cube${n}_${i}`,
        child = `rw_cube_${i}`,
        mirror = cube.mirror ?? bone.mirror ?? false;
      if (bones.some((b) => b.parent === bone.name && b.name === child))
        throw Error("Reserved cube child name: " + child);
      let builder = "CubeListBuilder.create()";
      if (Array.isArray(cube.uv)) {
        if (cube.uv.length !== 2 || !cube.uv.every(Number.isInteger))
          throw Error("Invalid entity box UV: " + bone.name);
        builder += `.texOffs(${cube.uv.join(",")}).mirror(${mirror}).addBox(${floats([...o, ...cube.size])},new CubeDeformation(${f(cube.inflate ?? 0)}))`;
        draws.push(`${name}.render(stack,consumer,light,overlay,color);`);
      } else {
        const mesh = faceMesh(cube, o, width, height, mirror)!,
          meshName = `MESH_${n}_${i}`;
        fields.push(`private static final float[] ${meshName}={${floats(mesh)}};`);
        draws.push(
          `stack.pushPose();${name}.translateAndRotate(stack);drawMesh(stack,consumer,${meshName},light,overlay,color);stack.popPose();`,
        );
      }
      source.push(
        `bone${n}.addOrReplaceChild("${child}",${builder},PartPose.offsetAndRotation(${floats([...pos, ...radians(r)])}));`,
      );
      fields.push(`private final ModelPart ${name};`);
      assignments.push(`${name}=part${n}.getChild("${child}");`);
    }
    const children = bones
      .filter((b) => b.parent === bone.name)
      .map((b) => `renderBone${names.get(b.name)}(stack,consumer,light,overlay,color,mask);`);
    boneDraws.push(
      `private void renderBone${n}(PoseStack stack,VertexConsumer consumer,int light,int overlay,int color,boolean[] mask){stack.pushPose();part${n}.translateAndRotate(stack);if(mask[${n}]&&visible[${n}]){${draws.join("\n")}}${children.join("\n")}stack.popPose();}`,
    );
    visiting.delete(bone.name);
    done.add(bone.name);
  }
  bones.forEach(emit);
  const animation = javaAnimation(c, entity, names, plan.animations, plan.controllers, particles, plan.bones);
  const visibility = bones
    .map(
      (bone, i) =>
        `visible[${i}]=${visualCondition(client.render?.visibility?.[bone.name], entity, c.id, "java", false)};`,
    )
    .join("\n");
  const layerFields: string[] = [],
    layerDraws: string[] = [];
  for (const [index, layer] of layers(entity).entries()) {
    const spec = material(layer.material),
      mask = new Set(layer.bones ?? names.keys()),
      field = `MASK_${index}`;
    layerFields.push(
      `private static final boolean[] ${field}={${bones.map((b) => mask.has(b.name)).join(",")}};private static final ResourceLocation TEXTURE_${index}=ResourceLocation.parse(${JSON.stringify(c.id + ":" + layer.texture.replace(/\.png$/, "") + ".png")});`,
    );
    let texture = `TEXTURE_${index}`;
    for (const [i, variant] of Array.from((layer.variants ?? []).entries()).reverse()) {
      const field = `TEXTURE_${index}_VARIANT_${i}`;
      layerFields.push(
        `private static final ResourceLocation ${field}=ResourceLocation.parse(${JSON.stringify(c.id + ":" + variant.texture.replace(/\.png$/, "") + ".png")});`,
      );
      texture = `(${visualCondition(variant.when, entity, c.id, "java", false)}?${field}:${texture})`;
    }
    layerDraws.push(
      `if(${visualCondition(layer.when, entity, c.id, "java", false)})drawPass(stack,buffers.getBuffer(${javaMaterialPass(spec, texture)}),${spec.emissive ? "LightTexture.FULL_BRIGHT" : "light"},OverlayTexture.NO_OVERLAY,${javaTint(spec, entity, c.id)},${field},${javaUv(layer.material?.uv, entity, c.id)});`,
    );
  }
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
  const rootDraw = bones
    .filter((b) => !b.parent)
    .map((b) => `renderBone${names.get(b.name)}(stack,consumer,light,overlay,color,mask);`)
    .join("\n");
  const clazz = `SharedEntityModel${index}`;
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
  public static <T extends Mob> MobRenderer<T,${clazz}<T>> renderer(EntityRendererProvider.Context context,java.util.function.Function<T,String> behavior,java.util.function.ToLongFunction<T> behaviorAge,java.util.function.BiFunction<T,String,String> actionState,java.util.function.ToLongBiFunction<T,String> actionAge,ResourceLocation texture){return new MobRenderer<T,${clazz}<T>>(context,new ${clazz}<>(behavior,behaviorAge,actionState,actionAge),0.5f){
    ${layerDraws.length || hasEffects ? `{addLayer(new RenderLayer<T,${clazz}<T>>(this){@Override public void render(PoseStack stack,MultiBufferSource buffers,int light,T entity,float limbSwing,float limbSwingAmount,float partial,float age,float headYaw,float headPitch){${layerDraws.length ? `getParentModel().renderLayers(entity,limbSwingAmount,age,stack,buffers,light);` : ""}${hasEffects ? `getParentModel().emitEffects(entity,stack,partial);` : ""}}});}` : ""}
    @Override public ResourceLocation getTextureLocation(T entity){return texture;}
    @Override protected void setupRotations(T entity,PoseStack stack,float bob,float bodyYaw,float partial,float scale){super.setupRotations(entity,stack,bob,entity.isNoAi()?Mth.rotLerp(partial,entity.yRotO,entity.getYRot()):bodyYaw,partial,scale);}
    ${hasEffects ? `@Override public void render(T entity,float yaw,float partial,PoseStack stack,MultiBufferSource buffers,int light){getModel().renderOriginInverse.set(stack.last().pose()).invert();super.render(entity,yaw,partial,stack,buffers,light);}` : ""}
  };}
}`,
  };
}
