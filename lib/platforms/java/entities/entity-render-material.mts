import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type { EntityMaterial, VisualNumber } from "../../../../sdk/entity-visuals.mts";
import { visualNumber } from "../../../compiler/entities/visual-condition.mts";

export function javaMaterialPass(spec: Required<EntityMaterial>, texture: string) {
  const mode = { opaque: 0, cutout: 1, translucent: 2, additive: 3 }[spec.blend];
  if (spec.depthTest === "lessEqual" && spec.depthWrite && spec.blend !== "additive" && !(spec.blend === "opaque" && !spec.cull)) {
    const type =
      spec.blend === "opaque"
        ? "entitySolid"
        : spec.blend === "translucent"
          ? spec.cull
            ? "entityTranslucentCull"
            : "entityTranslucent"
          : spec.cull
            ? "entityCutout"
            : "entityCutoutNoCull";
    return `RenderType.${type}(${texture})`;
  }
  return `MaterialPass.get(${texture},${mode},${spec.cull},${spec.depthWrite},${spec.depthTest === "always"})`;
}

export function javaTint(
  spec: Required<EntityMaterial>,
  entity: EntityPlan,
  namespace: string,
) {
  const values = spec.tint;
  if (values.every((n) => typeof n === "number")) {
    const rgba = values as readonly number[];
    return String(
      (Math.round(rgba[3] * 255) << 24) |
        (Math.round(rgba[0] * 255) << 16) |
        (Math.round(rgba[1] * 255) << 8) |
        Math.round(rgba[2] * 255),
    );
  }
  return `color(${values.map((value) => visualNumber(value, entity, namespace, "java", false, true)).join(",")})`;
}

export function javaUv(value: EntityMaterial["uv"], entity: EntityPlan, namespace: string) {
  if (!value) return "null";
  const emit = (values: readonly VisualNumber[]) =>
    values
      .map((value) => `finiteVisual(${visualNumber(value, entity, namespace, "java", false)})`)
      .join(",");
  return `new UV(${emit(value.offset ?? [0, 0])},${emit(value.scale ?? [1, 1])})`;
}

/** Custom state shards and UV transforms use the native vertex pipeline on both Java loaders. */
export const javaMaterialRuntime = `
  private static float clampVisual(double n){return Double.isFinite(n)?(float)Math.max(0,Math.min(1,n)):0;}
  private static float finiteVisual(double n){return Double.isFinite(n)?(float)n:0;}
  private static int color(float r,float g,float b,float a){return Math.round(a*255)<<24|Math.round(r*255)<<16|Math.round(g*255)<<8|Math.round(b*255);}
  private record UV(float u,float v,float su,float sv){}
  private record UVConsumer(VertexConsumer delegate,UV uv) implements VertexConsumer {
    @Override public VertexConsumer addVertex(float x,float y,float z){delegate.addVertex(x,y,z);return this;}
    @Override public VertexConsumer setColor(int r,int g,int b,int a){delegate.setColor(r,g,b,a);return this;}
    @Override public VertexConsumer setUv(float u,float v){delegate.setUv(uv.u()+u*uv.su(),uv.v()+v*uv.sv());return this;}
    @Override public VertexConsumer setUv1(int u,int v){delegate.setUv1(u,v);return this;}
    @Override public VertexConsumer setUv2(int u,int v){delegate.setUv2(u,v);return this;}
    @Override public VertexConsumer setNormal(float x,float y,float z){delegate.setNormal(x,y,z);return this;}
  }
  private static final class MaterialPass extends RenderType {
    private record Key(ResourceLocation texture,int blend,boolean cull,boolean depthWrite,boolean alwaysVisible){}
    private static final java.util.Map<Key,RenderType> CACHE=new java.util.HashMap<>();
    static RenderType get(ResourceLocation texture,int blend,boolean cull,boolean depthWrite,boolean alwaysVisible){return CACHE.computeIfAbsent(new Key(texture,blend,cull,depthWrite,alwaysVisible),MaterialPass::new);}
    private MaterialPass(Key key){this(key,states(key));}
    private MaterialPass(Key key,java.util.List<RenderStateShard> states){super("rimeweave_material",DefaultVertexFormat.NEW_ENTITY,VertexFormat.Mode.QUADS,1536,false,key.blend()>=2,()->states.forEach(RenderStateShard::setupRenderState),()->states.forEach(RenderStateShard::clearRenderState));}
    private static java.util.List<RenderStateShard> states(Key key){return java.util.List.of(
      new TextureStateShard(key.texture(),false,false),
      key.blend()==0?RENDERTYPE_ENTITY_SOLID_SHADER:key.blend()==1?RENDERTYPE_ENTITY_CUTOUT_SHADER:RENDERTYPE_ENTITY_TRANSLUCENT_SHADER,
      key.blend()==3?LIGHTNING_TRANSPARENCY:key.blend()==2?TRANSLUCENT_TRANSPARENCY:NO_TRANSPARENCY,
      key.alwaysVisible()?NO_DEPTH_TEST:LEQUAL_DEPTH_TEST,key.cull()?CULL:NO_CULL,LIGHTMAP,OVERLAY,NO_LAYERING,MAIN_TARGET,DEFAULT_TEXTURING,
      key.depthWrite()?COLOR_DEPTH_WRITE:COLOR_WRITE,DEFAULT_LINE,NO_COLOR_LOGIC);
    }
  }
`;
