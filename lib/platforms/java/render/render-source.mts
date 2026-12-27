import { skins } from "../../../../sdk/render/skins.mts";

/** Client world pass. Frames share the existing per-player payload channel with HUDs. */
export function worldRenderHook(loader: "fabric" | "neoforge" | "forge") {
  if (loader === "fabric")
    return `net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents.START_CLIENT_TICK.register(HudWorldViews::rememberMotion);
    net.fabricmc.fabric.api.client.rendering.v1.WorldRenderEvents.AFTER_ENTITIES.register(ctx -> {
      HudWorldViews.draw(ctx.matrixStack(),ctx.camera());
      drawSurfaces(ctx.matrixStack(),ctx.camera());
    });`;
  const neo = loader === "neoforge";
  const event =
    (neo ? "net.neoforged.neoforge" : "net.minecraftforge") + ".client.event.RenderLevelStageEvent";
  return `${neo ? "NeoForge" : "MinecraftForge"}.EVENT_BUS.addListener((${event} event) -> {
      if(event.getStage()==${event}.Stage.AFTER_ENTITIES) drawSurfaces(event.getPoseStack(),event.getCamera());
    });`;
}

export function worldRenderSource(fabric: boolean) { return `
  private record Surface(net.minecraft.client.multiplayer.ClientLevel world,long expires,float[] vertices,int[] colors,float[] uv,ResourceLocation[] textures,double x,double y,double z) {}
  private static final java.util.Map<String,Surface> surfaces=new java.util.HashMap<>();
  private static final net.minecraft.core.Direction[] faces={
    net.minecraft.core.Direction.WEST,net.minecraft.core.Direction.EAST,net.minecraft.core.Direction.DOWN,
    net.minecraft.core.Direction.UP,net.minecraft.core.Direction.NORTH,net.minecraft.core.Direction.SOUTH
  };
  private static final java.util.Map<String,ResourceLocation> skins=java.util.Map.of(
    ${Object.entries(skins)
      .map(([key, path]) => `"@${key}",ResourceLocation.parse("minecraft:textures/entity/${path}.png")`)
      .join(",\n    ")}
  );
  private static int material(JsonArray a,float[] uv,ResourceLocation[] textures,int offset) {
    if(a.size()<11||a.get(5).isJsonNull())return 0xff000000|a.get(4).getAsInt();
    String source=a.get(5).getAsString();
    int face=a.get(6).getAsInt();
    var skin=skins.get(source);
    if(skin!=null){
      textures[offset/4]=skin;
      for(int i=0;i<4;i++)uv[offset+i]=a.get(7+i).getAsFloat();
      return face==3?0xffffffff:face==2?0xff888888:face<2?0xffc6c6c6:0xffededed;
    }
    var id=ResourceLocation.tryParse(source);
    if(id==null||face<0||face>=faces.length||!net.minecraft.core.registries.BuiltInRegistries.BLOCK.containsKey(id))
      return 0xff000000|a.get(4).getAsInt();
    var state=net.minecraft.core.registries.BuiltInRegistries.BLOCK.get(id).defaultBlockState();
    var mc=Minecraft.getInstance();
    var model=mc.getBlockRenderer().getBlockModel(state);
    var quads=model.getQuads(state,faces[face],net.minecraft.util.RandomSource.create(42));
    var sprite=quads.isEmpty()?model.getParticleIcon():quads.get(0).getSprite();
    if(sprite==null)return 0xff000000|a.get(4).getAsInt();
    textures[offset/4]=net.minecraft.client.renderer.texture.TextureAtlas.LOCATION_BLOCKS;
    uv[offset]=sprite.getU(a.get(7).getAsFloat());
    uv[offset+1]=sprite.getV(a.get(8).getAsFloat());
    uv[offset+2]=sprite.getU(a.get(9).getAsFloat());
    uv[offset+3]=sprite.getV(a.get(10).getAsFloat());
    int color=0xffffff;
    if(!quads.isEmpty()&&quads.get(0).isTinted())
      color=mc.getBlockColors().getColor(state,null,null,quads.get(0).getTintIndex());
    float light=face==3?1f:face==2?.5f:face<2?.72f:.86f;
    return 0xff000000|((int)(((color>>16)&255)*light)<<16)|((int)(((color>>8)&255)*light)<<8)|(int)((color&255)*light);
  }
  private static void surface(JsonObject data) {
    var world=Minecraft.getInstance().level;
    String key=data.get("surface").getAsString();
    if(world==null || data.get("ttl").getAsInt()==0){surfaces.remove(key);return;}
    JsonArray tiles=data.getAsJsonArray("tiles");
    if(tiles.size()>2048 || (surfaces.size()>=64&&!surfaces.containsKey(key)))return;
    JsonObject origin=data.getAsJsonObject("center"),right=data.getAsJsonObject("right");
    float rx=right.get("x").getAsFloat(),rz=right.get("z").getAsFloat();
    float ry=right.has("y")?right.get("y").getAsFloat():0;
    var up=data.getAsJsonObject("up");
    float ux=up==null?0:up.get("x").getAsFloat(),uy=up==null?1:up.get("y").getAsFloat(),uz=up==null?0:up.get("z").getAsFloat();
    float[] xyz=new float[12*tiles.size()];int[] rgb=new int[tiles.size()];
    float[] uv=new float[4*tiles.size()];
    ResourceLocation[] textures=new ResourceLocation[tiles.size()];
    int i=0,j=0;
    for(JsonElement tile:tiles){
      JsonArray a=tile.getAsJsonArray();
      float x=a.get(0).getAsFloat(),y=a.get(1).getAsFloat(),w=a.get(2).getAsFloat()/2,h=a.get(3).getAsFloat()/2;
      rgb[j]=material(a,uv,textures,j*4);j++;
      // Portal faces carry a 3D center plus orthonormal axes in display space.
      boolean spatial=a.size()>=18;
      for(int k=0;k<4;k++){
        float u=k<2?-w:w,v=k==0||k==3?h:-h;
        float px=x+u,py=y+v,pz=0;
        if(spatial){
          px=x+u*a.get(12).getAsFloat()+v*a.get(15).getAsFloat();
          py=y+u*a.get(13).getAsFloat()+v*a.get(16).getAsFloat();
          pz=a.get(11).getAsFloat()+u*a.get(14).getAsFloat()+v*a.get(17).getAsFloat();
        }
        xyz[i++]=px*rx+py*ux+pz*rz;xyz[i++]=px*ry+py*uy;xyz[i++]=px*rz+py*uz-pz*rx;
      }
    }
    surfaces.put(key,new Surface(world,data.get("ttl").getAsInt()<0?Long.MAX_VALUE:world.getGameTime()+data.get("ttl").getAsInt(),xyz,rgb,uv,textures,
      origin.get("x").getAsDouble(),origin.get("y").getAsDouble(),origin.get("z").getAsDouble()));
  }
  private static void drawSurfaces(com.mojang.blaze3d.vertex.PoseStack pose,net.minecraft.client.Camera camera) {
    if(pose==null||surfaces.isEmpty())return;
    var mc=Minecraft.getInstance();
    surfaces.values().removeIf(s->s.world!=mc.level||s.expires<=s.world.getGameTime());
    if(surfaces.isEmpty())return;
    var eye=camera.getPosition();
    var buffers=mc.renderBuffers().bufferSource();
    java.util.Set<ResourceLocation> textures=new java.util.HashSet<>();
    for(Surface s:surfaces.values())java.util.Collections.addAll(textures,s.textures);
    for(ResourceLocation texture:textures)drawTiles(pose,eye,buffers,texture);
  }
  private static void drawTiles(com.mojang.blaze3d.vertex.PoseStack pose,net.minecraft.world.phys.Vec3 eye,
      net.minecraft.client.renderer.MultiBufferSource.BufferSource buffers,ResourceLocation texture) {
    boolean textured=texture!=null;
    var type=textured?net.minecraft.client.renderer.RenderType.entityCutoutNoCull(texture):net.minecraft.client.renderer.RenderType.debugQuads();
    var vertices=buffers.getBuffer(type);
    for(var entry:surfaces.entrySet()){
      ${fabric ? "if(!HudWorldViews.includeSurface(entry.getKey()))continue;" : ""}
      Surface s=entry.getValue();
      pose.pushPose();
      pose.translate(s.x-eye.x,s.y-eye.y,s.z-eye.z);
      var matrix=pose.last().pose();
      for(int i=0;i<s.vertices.length;i+=3) {
        int base=(i/12)*4,k=(i/3)%4;
        if(!java.util.Objects.equals(s.textures[i/12],texture))continue;
        vertices.addVertex(matrix,s.vertices[i],s.vertices[i+1],s.vertices[i+2]).setColor(s.colors[i/12]);
        if(textured)vertices.setUv(s.uv[base+(k<2?0:2)],s.uv[base+(k==0||k==3?1:3)])
          .setOverlay(net.minecraft.client.renderer.texture.OverlayTexture.NO_OVERLAY)
          .setLight(0xf000f0).setNormal(0,1,0);
      }
      pose.popPose();
    }
    buffers.endBatch(type);
  }`;
}

export const captureBlocksSource = `
        case "dimension.capture":{
          BlockPos origin=BlockPos.containing(vector(a.getAsJsonObject("origin")));
          int width=a.get("width").getAsInt(),depth=a.get("depth").getAsInt();
          int start=a.get("start").getAsInt(),count=a.get("count").getAsInt();
          if(count<1||count>4096||width<1||depth<1)throw new IllegalArgumentException("Invalid capture");
          List<String> blocks=new ArrayList<>(count);
          for(int i=start;i<start+count;i++){
            BlockPos p=origin.offset(i%width,i/width/depth,i/width%depth);
            if(!level.hasChunkAt(p)||level.isOutsideBuildHeight(p)){blocks.add(null);continue;}
            var state=level.getBlockState(p);
            blocks.add(state.isAir()?null:BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString());
          }
          return blocks;
        }`;
