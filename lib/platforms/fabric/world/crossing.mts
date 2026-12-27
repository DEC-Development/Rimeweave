export const cameraTransition = `  private double lastDistance=Double.NaN;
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
  }`;

export const crossingMotion = `  private static Vec3 incomingMotion=Vec3.ZERO;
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
  }`;
