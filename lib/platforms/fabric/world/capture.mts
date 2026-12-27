export function captureViews(id: string) {
  return `  private static final class ViewCamera extends Camera {
    ViewCamera(Minecraft mc,Vec3 pos,Plane plane,float delta){
      setup(mc.level,mc.getCameraEntity(),true,false,delta);
      setPosition(pos);
      var direction=plane.normal;
      setRotation((float)Math.toDegrees(Math.atan2(-direction.x,direction.z)),(float)-Math.toDegrees(Math.asin(direction.y)));
      apply(this,orientation(direction,plane.up));
    }
  }
  // LevelRenderer clears color and depth with the current fog color. GL clears
  // respect both the scissor and write masks, including those left by the last pass.
  private static void beginWorld(Minecraft mc){
    mc.getMainRenderTarget().bindWrite(true);
    RenderSystem.disableScissor();
    RenderSystem.colorMask(true,true,true,true);
    RenderSystem.depthMask(true);
    RenderSystem.clearDepth(1.0);
  }
  private static final float[] OPAQUE={0,0,0,1};
  public static void capture(DeltaTracker time){
    if(capturing||views.isEmpty())return;
    var mc=Minecraft.getInstance();
    views.values().removeIf(v->{if(v.level==mc.level)return false;v.release();return true;});
    if(mc.level==null||mc.getCameraEntity()==null)return;
    var projection=new Matrix4f(RenderSystem.getProjectionMatrix());
    var sorting=RenderSystem.getVertexSorting();
    // Vanilla folds walk/hurt bob into projection, not Camera.position. Recover the
    // optical center (inverse projection of the homogeneous depth axis).
    var camera=mc.gameRenderer.getMainCamera();
    var eye=camera.getPosition();
    var frustum=new net.minecraft.client.renderer.culling.Frustum(
      new Matrix4f().rotation(camera.rotation()).transpose(),projection);
    frustum.prepare(eye.x,eye.y,eye.z);
    Matrix4f inverse=null;
    Vec3 opticalEye=null;
    int refreshBudget=1;
    try {
      for(var v:views.values()){
        v.ready=false;
        // After crossing, the return plane is usually just behind the near clip.
        // Reject it before mapping the eye, allocating a target or drawing a second world.
        if(!frustum.isVisible(v.bounds))continue;
        if(inverse==null){
          inverse=new Matrix4f(projection).invert();
          var center=inverse.transform(new org.joml.Vector4f(0,0,1,0));
          var shift=new org.joml.Vector3f(center.x,center.y,center.z).div(center.w).rotate(camera.rotation());
          opticalEye=eye.add(shift.x,shift.y,shift.z);
        }
        refreshBudget=v.render(mc,time,opticalEye,inverse,v.primary,refreshBudget);
      }
    }
    finally {
      if(capturing){
        capturing=false;
        beginWorld(mc);
        RenderSystem.setProjectionMatrix(projection,sorting);
      }
    }
  }
  private int render(Minecraft mc,DeltaTracker time,Vec3 origin,Matrix4f inverse,Image output,int budget){
    var game=mc.gameRenderer;
    var viewer=game.getMainCamera();
    Vec3 toScreen=screen.center.subtract(origin);
    if(toScreen.dot(screen.normal)>=0)return budget;
    Vec3 pos=grid!=null?grid.map(origin):relative?origin.add(eye):eye;
    if(pos==null||!level.hasChunkAt(net.minecraft.core.BlockPos.containing(window.center)))return budget;
    Vec3 delta=window.center.subtract(pos);
    double depth=delta.dot(window.normal);
    if(depth<0.01||depth>=far)return budget;
    double n=near==0?depth:near, scale=n/depth;
    double x=-delta.dot(window.right()),y=delta.dot(window.up);
    boolean nested=output!=primary;
    float strength=warp==null?0:warp.strength(-toScreen.dot(screen.normal));
    // A warped ray can sample outside the visible crop. Keep the full source until fade-out.
    if(nested||strength>0){left=bottom=-.5;right=top=.5;}
    else crop(viewer,inverse,origin);
    double l=left,r=right,b=bottom,t=top;
    Matrix4f projection=new Matrix4f().setFrustum(
      (float)((x+left*window.width)*scale),(float)((x+right*window.width)*scale),
      (float)((y+bottom*window.height)*scale),(float)((y+top*window.height)*scale),(float)n,(float)far);
    var camera=new ViewCamera(mc,pos,window,time.getGameTimeDeltaPartialTick(false));
    var rotation=new Matrix4f().rotation(camera.rotation()).transpose();
    var main=mc.getMainRenderTarget();
    var frustum=new net.minecraft.client.renderer.culling.Frustum(rotation,projection);
    frustum.prepare(pos.x,pos.y,pos.z);
    Map<String,Image> overlays;
    if(nested){
      // Read the previous completed image while drawing into the main framebuffer.
      // The blit below updates the cache only after all sampling has finished.
      overlays=Map.of();
      if(output.origin!=null && through(this,pos,frustum)){
        for(var entry:views.entrySet())if(entry.getValue()==this){overlays=Map.of(entry.getKey(),output);break;}
      }
    }else{
      visible.clear();
      for(var entry:views.entrySet()){
        var child=entry.getValue();
        if(!through(child,pos,frustum))continue;
        var image=children.computeIfAbsent(entry.getKey(),key->new Image());
        long age=level.getGameTime()-image.tick;
        if(budget>0 && (image.origin==null||age>=3||image.origin.distanceToSqr(pos)>.01)){
          child.render(mc,time,pos,null,image,0);
          budget--;
        }
        if(image.origin!=null)visible.put(entry.getKey(),image);
      }
      overlays=visible;
    }
    int width=nested?Math.min(512,main.width):main.width;
    int height=nested?Math.min(512,main.height):main.height;
    if(output.texture==null||output.texture.width!=width||output.texture.height!=height){
      output.release();output.texture=new TextureTarget(width,height,false,Minecraft.ON_OSX);
      output.texture.setFilterMode(GL30.GL_LINEAR);
    }
    var texture=output.texture;
    pass=overlays;
    capturing=true;
    beginWorld(mc);
    game.resetProjectionMatrix(projection);
    mc.levelRenderer.prepareCullFrustum(pos,rotation,projection);
    try {
      mc.levelRenderer.renderLevel(time,false,camera,game,game.lightTexture(),rotation,projection);
    } finally {
      pass=null;
      ((SectionPass)mc.levelRenderer).${id}$restoreSections();
    }
    RenderSystem.disableScissor();
    GL30.glBindFramebuffer(GL30.GL_READ_FRAMEBUFFER,main.frameBufferId);
    GL30.glBindFramebuffer(GL30.GL_DRAW_FRAMEBUFFER,texture.frameBufferId);
    try {
      GL30.glBlitFramebuffer(0,0,main.width,main.height,0,0,texture.width,texture.height,
        GL30.GL_COLOR_BUFFER_BIT,nested?GL30.GL_LINEAR:GL30.GL_NEAREST);
      // Vanilla position_tex discards zero-alpha fragments. The captured sky and
      // translucent terrain are already composited. Preserve RGB and seal alpha.
      RenderSystem.colorMask(false,false,false,true);
      GL30.glClearBufferfv(GL30.GL_COLOR,0,OPAQUE);
    } finally {
      RenderSystem.colorMask(true,true,true,true);
      main.bindWrite(true);
    }
    output.warpStrength=strength;
    output.left=l;output.right=r;output.bottom=b;output.top=t;
    output.origin=origin;output.tick=level.getGameTime();
    if(!nested)ready=true;
    return budget;
  }`;
}
