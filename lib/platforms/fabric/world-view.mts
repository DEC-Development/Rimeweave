// Run before vanilla sets up the main frustum. Each pass finishes before the next begins.
export function worldViewSources(id: string) {
  const pkg = `rimeweave.mod_${id}`;
  const name = `${id}.world-view.mixins.json`;
  const config = {
    required: true,
    minVersion: "0.8",
    package: `${pkg}.mixin.view`,
    compatibilityLevel: "JAVA_21",
    client: ["WorldViewMixin", "ViewSectionsMixin", "ViewCameraMixin", "ViewMotionMixin"],
  };
  const mixin = `package ${pkg}.mixin.view;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.renderer.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
@Mixin(GameRenderer.class)
public abstract class WorldViewMixin {
  @Inject(method="renderLevel",at=@At(value="INVOKE",target="Lnet/minecraft/client/renderer/LevelRenderer;prepareCullFrustum(Lnet/minecraft/world/phys/Vec3;Lorg/joml/Matrix4f;Lorg/joml/Matrix4f;)V"))
  private void captureViews(DeltaTracker time, CallbackInfo ci) { ${pkg}.HudWorldViews.capture(time); }
}`;
  const motion = `package ${pkg}.mixin.view;
import net.minecraft.client.multiplayer.ClientPacketListener;
import net.minecraft.network.protocol.game.ClientboundPlayerPositionPacket;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.invoke.arg.Args;

@Mixin(ClientPacketListener.class)
public abstract class ViewMotionMixin {
  @ModifyArgs(method="handleMovePlayer",at=@At(value="INVOKE",target="Lnet/minecraft/world/entity/player/Player;setDeltaMovement(DDD)V"))
  private void ${id}$carryVelocity(Args args, ClientboundPlayerPositionPacket packet){
    var velocity=${pkg}.HudWorldViews.crossingVelocity(packet);
    if(velocity!=null){args.set(0,velocity.x);args.set(1,velocity.y);args.set(2,velocity.z);}
  }
}`;
  const camera = `package ${pkg}.mixin.view;
import net.minecraft.client.Camera;
import net.minecraft.world.phys.Vec3;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.BlockGetter;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
@Mixin(Camera.class)
public abstract class ViewCameraMixin {
  @Shadow protected abstract void setPosition(Vec3 pos);
  @Shadow protected abstract void setRotation(float yaw,float pitch);
  @Inject(method="setup",at=@At("RETURN"))
  private void transition(BlockGetter level,Entity actor,boolean detached,boolean mirrored,float partial,CallbackInfo ci){
    if(detached)return;
    var pose=${pkg}.HudWorldViews.transition((Camera)(Object)this);
    if(pose!=null)setPosition(pose.eye());
    ${pkg}.HudWorldViews.orient((Camera)(Object)this,pose);
  }
}`;
  const sections = `package ${pkg}.mixin.view;
import ${pkg}.HudWorldViews;
import it.unimi.dsi.fastutil.objects.ObjectArrayList;
import net.minecraft.client.Camera;
import net.minecraft.client.renderer.LevelRenderer;
import net.minecraft.client.renderer.ViewArea;
import net.minecraft.client.renderer.chunk.SectionRenderDispatcher.RenderSection;
import net.minecraft.client.renderer.culling.Frustum;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(LevelRenderer.class)
public abstract class ViewSectionsMixin implements HudWorldViews.SectionPass {
  @Shadow private ViewArea viewArea;
  @Shadow @Final @Mutable private ObjectArrayList<RenderSection> visibleSections;
  @Unique private ObjectArrayList<RenderSection> ${id}$saved;
  @Unique private final ObjectArrayList<RenderSection> ${id}$secondary=new ObjectArrayList<>();

  // Vanilla's asynchronous occlusion graph and rotation cache belong to the main eye.
  @Inject(method="setupRender",at=@At("HEAD"),cancellable=true)
  private void selectSections(Camera camera,Frustum frustum,boolean frozen,boolean spectator,CallbackInfo ci){
    if(!HudWorldViews.secondaryPass())return;
    ci.cancel();
    ${id}$saved=visibleSections;
    visibleSections=${id}$secondary;
    visibleSections.clear();
    if(viewArea==null)return;
    for(RenderSection section:viewArea.sections){
      if(!frustum.isVisible(section.getBoundingBox()))continue;
      // Keep pending rebuilds and block-entity-only sections, skip compiled empty space.
      var compiled=section.getCompiled();
      if(!section.isDirty()&&compiled.hasNoRenderableLayers()&&compiled.getRenderableBlockEntities().isEmpty())continue;
      visibleSections.add(section);
    }
    var eye=camera.getPosition();
    visibleSections.unstableSort(java.util.Comparator.comparingDouble(s->s.getOrigin().distToCenterSqr(eye)));
  }
  public void ${id}$restoreSections(){
    if(${id}$saved==null)return;
    visibleSections=${id}$saved;
    ${id}$saved=null;
    ${id}$secondary.clear();
  }
}`;
  const client = `package ${pkg};
import com.google.gson.JsonObject;
import com.mojang.blaze3d.pipeline.TextureTarget;
import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.*;
import net.minecraft.client.*;
import net.minecraft.client.renderer.GameRenderer;
import net.minecraft.world.phys.Vec3;
import org.joml.Matrix4f;
import org.lwjgl.opengl.GL30;
import java.util.*;

public final class HudWorldViews {
  private record Plane(Vec3 center, Vec3 normal, Vec3 right, Vec3 up, double width, double height) {
    net.minecraft.world.phys.AABB bounds(){
      Vec3 a=right.scale(width*.5),b=up.scale(height*.5);
      return new net.minecraft.world.phys.AABB(center,center).inflate(
        Math.abs(a.x)+Math.abs(b.x)+.001,Math.abs(a.y)+Math.abs(b.y)+.001,Math.abs(a.z)+Math.abs(b.z)+.001);
    }
    static Plane read(JsonObject p){
      Vec3 n=vector(p.getAsJsonObject("normal")).normalize();
      Vec3 up=vector(p.getAsJsonObject("up")).normalize();
      return new Plane(vector(p.getAsJsonObject("center")),n,up.cross(n).normalize(),up,
        p.get("width").getAsDouble(),p.get("height").getAsDouble());
    }
  }
  private Vec3 rotate(Vec3 v){
    return window.right.scale(-v.dot(screen.right)).add(window.up.scale(v.dot(screen.up)))
      .add(window.normal.scale(-v.dot(screen.normal)));
  }
  private static org.joml.Quaternionf orientation(Vec3 forward,Vec3 up){
    return new org.joml.Quaternionf().lookAlong(forward.toVector3f(),up.toVector3f()).conjugate();
  }
  private static void apply(Camera camera,org.joml.Quaternionf q){
    camera.rotation().set(q);
    q.transform(camera.getLookVector().set(0,0,-1));
    q.transform(camera.getUpVector().set(0,1,0));
    q.transform(camera.getLeftVector().set(-1,0,0));
  }
  private static Vec3 vector(JsonObject v){return new Vec3(v.get("x").getAsDouble(),v.get("y").getAsDouble(),v.get("z").getAsDouble());}
  private static final Map<String,HudWorldViews> views=new LinkedHashMap<>();
  public interface SectionPass {void ${id}$restoreSections();}
  public static boolean secondaryPass(){return capturing;}
  private static boolean capturing;
  private static Map<String,Image> pass;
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
  }
  private final net.minecraft.client.multiplayer.ClientLevel level;
  private final Plane screen,window;
  private final Warp warp;
  private record Warp(int steps,double fadeDistance,float[] uv) {
    static Warp read(JsonObject data){
      int n=data.get("steps").getAsInt();
      var points=data.getAsJsonArray("uv");
      if(n<1||n>32||points.size()!=(n+1)*(n+1))throw new IllegalArgumentException("Invalid view warp");
      float[] uv=new float[2*points.size()];
      for(int i=0;i<points.size();i++){
        int packed=(int)points.get(i).getAsLong();
        uv[2*i]=(packed>>>16)/65535f;
        uv[2*i+1]=(packed&65535)/65535f;
      }
      return new Warp(n,data.get("fadeDistance").getAsDouble(),uv);
    }
    float strength(double distance){
      if(fadeDistance<=0)return 1;
      // Leave the near-plane handoff completely unwarped.
      double t=Math.clamp((distance/fadeDistance-.25)/.75,0,1);
      return (float)(t*t*(3-2*t));
    }
    void draw(BufferBuilder buffer,Matrix4f matrix,Vec3 center,Vec3 axis,Vec3 vertical,float strength){
      for(int y=0;y<steps;y++)for(int x=0;x<steps;x++){
        for(int k=0;k<4;k++){
          int ix=x+((k==1||k==2)?1:0),iy=y+(k>=2?1:0);
          int index=2*(iy*(steps+1)+ix);
          float u=(float)ix/steps,v=(float)iy/steps;
          buffer.addVertex(matrix,(float)(center.x+axis.x*(u-.5)+vertical.x*(v-.5)),
            (float)(center.y+axis.y*(u-.5)+vertical.y*(v-.5)),
            (float)(center.z+axis.z*(u-.5)+vertical.z*(v-.5))).setUv(u+strength*(uv[index]-u),v+strength*(uv[index+1]-v));
        }
      }
    }
  }
  private final net.minecraft.world.phys.AABB bounds;
  private record Grid(Vec3 min,Vec3 size,int count,Vec3[] points) {
    static Grid read(JsonObject data){
      int n=data.get("count").getAsInt();
      var a=data.getAsJsonArray("points");
      if(n<2||n>8||a.size()!=3*n*n*n)throw new IllegalArgumentException("Invalid view grid");
      Vec3[] values=new Vec3[n*n*n];
      for(int i=0;i<values.length;i++)values[i]=new Vec3(a.get(i*3).getAsDouble(),a.get(i*3+1).getAsDouble(),a.get(i*3+2).getAsDouble());
      return new Grid(vector(data.getAsJsonObject("min")),vector(data.getAsJsonObject("size")),n,values);
    }
    Vec3 map(Vec3 p){
      Vec3 v=p.subtract(min).multiply(1/size.x,1/size.y,1/size.z).scale(count-1);
      if(v.x<0||v.y<0||v.z<0||v.x>count-1||v.y>count-1||v.z>count-1)return null;
      int x=Math.min(count-2,(int)v.x),y=Math.min(count-2,(int)v.y),z=Math.min(count-2,(int)v.z);
      Vec3 result=Vec3.ZERO;
      for(int i=0;i<8;i++){
        int a=i&1,b=(i>>1)&1,c=i>>2;
        double w=(a==0?1-v.x+x:v.x-x)*(b==0?1-v.y+y:v.y-y)*(c==0?1-v.z+z:v.z-z);
        result=result.add(points[x+a+count*(y+b+count*(z+c))].scale(w));
      }
      return result;
    }
  }
  private final Grid grid;
  private final boolean relative,follow;
  private double lastDistance=Double.NaN;
  private long crossingUntil;
  public record Pose(Vec3 eye,org.joml.Quaternionf orientation) {}
  private static org.joml.Quaternionf residual;
  private static long rollStart;
  public static void orient(Camera camera,Pose pose){
    if(capturing||camera!=Minecraft.getInstance().gameRenderer.getMainCamera())return;
    if(pose!=null){apply(camera,pose.orientation);return;}
    if(residual==null)return;
    float t=(System.nanoTime()-rollStart)/450000000f;
    if(t>=1){residual=null;return;}
    var correction=new org.joml.Quaternionf(residual).slerp(new org.joml.Quaternionf(),t*t*(3-2*t));
    apply(camera,new org.joml.Quaternionf(camera.rotation()).mul(correction));
  }
  private org.joml.Quaternionf throughRotation(org.joml.Quaternionf current){
    var f=current.transform(new org.joml.Vector3f(0,0,-1));
    var u=current.transform(new org.joml.Vector3f(0,1,0));
    return orientation(rotate(new Vec3(f.x,f.y,f.z)),rotate(new Vec3(u.x,u.y,u.z)));
  }
  // Only bridge the last near-plane gap while the server confirms a forward crossing.
  public static Pose transition(Camera camera){
    var mc=Minecraft.getInstance();
    if(capturing||camera!=mc.gameRenderer.getMainCamera()||mc.level==null)return null;
    Vec3 eye=camera.getPosition();
    for(var v:views.values()){
      if(!v.follow||v.grid==null||v.level!=mc.level)continue;
      Vec3 local=eye.subtract(v.screen.center);
      double d=local.dot(v.screen.normal),prev=v.lastDistance;
      v.lastDistance=d;
      if(d>.09||d<-.85||Math.abs(local.dot(v.screen.right()))>v.screen.width/2||
        Math.abs(local.dot(v.screen.up))>v.screen.height/2||!v.level.hasChunkAt(net.minecraft.core.BlockPos.containing(v.window.center))){
        v.crossingUntil=0;continue;
      }
      long now=v.level.getGameTime();
      if(prev>.09&&prev<1.5)v.crossingUntil=now+4;
      if(v.crossingUntil==0||now>v.crossingUntil||d>prev+.001) {v.crossingUntil=0;continue;}
      Vec3 mapped=v.grid.map(eye);
      if(mapped!=null)return new Pose(mapped,v.throughRotation(camera.rotation()));
    }
    return null;
  }
  private final Vec3 eye;
  private final double near,far;
  private final Image primary=new Image();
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
  }

  private HudWorldViews(JsonObject data){
    level=Minecraft.getInstance().level;
    screen=Plane.read(data.getAsJsonObject("screen"));
    bounds=screen.bounds();
    warp=data.has("warp")?Warp.read(data.getAsJsonObject("warp")):null;
    window=Plane.read(data.getAsJsonObject("window"));
    relative=data.has("offset");
    follow=data.has("follow")&&data.get("follow").getAsBoolean();
    grid=data.has("grid")?Grid.read(data.getAsJsonObject("grid")):null;
    eye=grid!=null?null:vector(data.getAsJsonObject(relative?"offset":"position"));
    near=data.has("near")?data.get("near").getAsDouble():0;
    far=data.get("far").getAsDouble();
  }
  static void receive(JsonObject data){
    String id=data.get("worldView").getAsString();
    var old=views.remove(id);
    if(old!=null){
      old.release();
      for(var v:views.values()){
        var removed=v.children.remove(id);
        if(removed!=null)removed.release();
        v.visible.remove(id);
      }
    }
    if(data.has("screen") && Minecraft.getInstance().level!=null && views.size()<8)
      views.put(id,new HudWorldViews(data));
  }
  private void release(){primary.release();children.values().forEach(Image::release);children.clear();visible.clear();}
  private static Vec3 incomingMotion=Vec3.ZERO;
  private static long incomingTick=-100;
  static void rememberMotion(Minecraft mc){
    if(mc.player==null||views.isEmpty()||mc.player.onGround())return;
    // The floor under a horizontal view may zero the landing tick's Y before teleport arrives.
    incomingMotion=mc.player.getDeltaMovement();
    incomingTick=mc.level.getGameTime();
  }
  // Vanilla has applied the destination but has not yet zeroed motion for the absolute axes.
  public static Vec3 crossingVelocity(net.minecraft.network.protocol.game.ClientboundPlayerPositionPacket packet){
    var mc=Minecraft.getInstance();
    var player=mc.player;
    if(player==null||!packet.getRelativeArguments().equals(Set.of(
      net.minecraft.world.entity.RelativeMovement.Y_ROT,net.minecraft.world.entity.RelativeMovement.X_ROT)))return null;
    for(var view:views.values()){
      if(!view.follow||view.level!=mc.level||view.grid==null)continue;
      var window=view.window;
      var local=player.getBoundingBox().getCenter().subtract(window.center);
      double depth=local.dot(window.normal),margin=player.getBbHeight()*.5+.15;
      if(depth< -margin||depth>3+margin||Math.abs(local.dot(window.right))>window.width/2+margin||
          Math.abs(local.dot(window.up))>window.height/2+margin)continue;
      var in=view.screen.normal.scale(-1);
      if(Math.abs(in.y)<1e-6 && Math.abs(window.normal.y)<1e-6){
        double turn=Math.toRadians(packet.getYRot());
        if(Math.abs(Math.cos(turn)-in.dot(window.normal))>.0001||Math.abs(Math.sin(turn)-(in.x*window.normal.z-in.z*window.normal.x))>.0001)continue;
        residual=null;
      }else{
        float rad=(float)(Math.PI/180);
        var before=new org.joml.Quaternionf().rotationYXZ((180-player.getYRot())*rad,-player.getXRot()*rad,0);
        var after=new org.joml.Quaternionf().rotationYXZ((180-player.getYRot()-packet.getYRot())*rad,-(player.getXRot()+packet.getXRot())*rad,0);
        residual=after.conjugate().mul(view.throughRotation(before)).normalize();
        rollStart=System.nanoTime();
      }
      view.crossingUntil=0;
      var velocity=player.getDeltaMovement();
      if(view.screen.normal.y>.999 && mc.level.getGameTime()-incomingTick<=4 && velocity.y>=-.09 && incomingMotion.y<velocity.y)
        velocity=new Vec3(velocity.x,incomingMotion.y,velocity.z);
      incomingTick=-100;
      return view.rotate(velocity).scale(window.height/view.screen.height);
    }
    return null;
  }
  static void clear(){incomingTick=-100;residual=null;views.values().forEach(HudWorldViews::release);views.clear();}
  private static final class ViewCamera extends Camera {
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
  }
  static void draw(PoseStack pose, Camera camera){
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
  }
}`;
  return { name, config, mixin, sections, camera, motion, client };
}
