// Run before vanilla sets up the main frustum. Each pass finishes before the next begins.
export function worldViewMixins(id: string, pkg: string) {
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
  return { mixin, sections, camera, motion };
}
