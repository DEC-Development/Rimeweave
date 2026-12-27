export const surfaceImages = `  private static Map<String,Image> pass;
  private final Map<String,Image> children=new LinkedHashMap<>();
  private final Map<String,Image> visible=new LinkedHashMap<>();
  private static final class Image {
    TextureTarget texture;
    Vec3 origin;
    long tick;
    float warpStrength;
    double left=-.5,right=.5,bottom=-.5,top=.5;
    void release(){if(texture!=null)texture.destroyBuffers();}
  }
  static boolean includeSurface(String key){return pass==null||pass.containsKey(key);}
  // A plane may see itself again through a different exit. Only exclude the exit itself.
  private boolean through(HudWorldViews other, Vec3 pos,net.minecraft.client.renderer.culling.Frustum frustum){
    var s=other.screen;
    var gap=s.center.subtract(window.center);
    if(Math.abs(gap.dot(window.normal))<.001 && s.normal.dot(window.normal)>.9999 &&
       Math.abs(gap.dot(window.right))<.001 && Math.abs(gap.dot(window.up))<(s.height+window.height)/2)return false;
    return pos.subtract(s.center).dot(s.normal)>.01 && frustum.isVisible(other.bounds);
  }`;

export const surfaceCrop = `  private final Image primary=new Image();
  private boolean ready;
  private double left,right,bottom,top;
  // Allocate the full texture to the visible part of the plane, even at arm's length.
  private void crop(Camera viewer,Matrix4f inverse,Vec3 origin){
    left=bottom=-.5;right=top=.5;
    double loX=.5,hiX=-.5,loY=.5,hiY=-.5;
    Vec3 delta=screen.center.subtract(origin);
    for(int i=0;i<4;i++){
      var clip=inverse.transform(new org.joml.Vector4f((i&1)==0?-1:1,i<2?-1:1,0,1));
      var world=new org.joml.Vector3f(clip.x,clip.y,clip.z).div(clip.w).rotate(viewer.rotation());
      Vec3 ray=viewer.getPosition().add(world.x,world.y,world.z).subtract(origin);
      double dot=ray.dot(screen.normal);
      if(dot>=-1e-6)return;
      Vec3 hit=ray.scale(delta.dot(screen.normal)/dot).subtract(delta);
      double u=hit.dot(screen.right())/screen.width,v=hit.dot(screen.up)/screen.height;
      loX=Math.min(loX,u);hiX=Math.max(hiX,u);loY=Math.min(loY,v);hiY=Math.max(hiY,v);
    }
    left=Math.max(-.5,loX-.002);right=Math.min(.5,hiX+.002);
    bottom=Math.max(-.5,loY-.002);top=Math.min(.5,hiY+.002);
  }`;

export const drawSurfaces = `  static void draw(PoseStack pose, Camera camera){
    if(pose==null)return;
    var matrix=pose.last().pose();
    for(var entry:views.entrySet()){
      var view=entry.getValue();
      Image image=pass!=null?pass.get(entry.getKey()):view.ready?view.primary:null;
      if(image==null||view.level!=Minecraft.getInstance().level)continue;
      var s=view.screen;
      Vec3 center=s.center.subtract(camera.getPosition());
      Vec3 axis=s.right.scale(s.width),vertical=s.up.scale(s.height);
      boolean blend=GL30.glIsEnabled(GL30.GL_BLEND);
      RenderSystem.disableBlend();
      RenderSystem.enableDepthTest();
      RenderSystem.depthFunc(GL30.GL_LEQUAL);
      RenderSystem.depthMask(true);
      RenderSystem.setShader(GameRenderer::getPositionTexShader);
      RenderSystem.setShaderTexture(0,image.texture.getColorTextureId());
      var buffer=Tesselator.getInstance().begin(VertexFormat.Mode.QUADS,DefaultVertexFormat.POSITION_TEX);
      if(image.warpStrength>0){
        view.warp.draw(buffer,matrix,center,axis,vertical,image.warpStrength);
      }else for(int i=0;i<4;i++){
        boolean left=i==0||i==3,top=i>=2;
        var p=center.add(axis.scale(left?image.left:image.right)).add(vertical.scale(top?image.top:image.bottom));
        buffer.addVertex(matrix,(float)p.x,(float)p.y,(float)p.z).setUv(left?0:1,top?1:0);
      }
      try {
        BufferUploader.drawWithShader(buffer.buildOrThrow());
      } finally {
        if(blend)RenderSystem.enableBlend();
      }
    }
  }`;
