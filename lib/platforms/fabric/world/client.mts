import { captureViews } from "./capture.mts";
import { cameraTransition, crossingMotion } from "./crossing.mts";
import { planeGeometry, warpMesh, viewGrid } from "./geometry.mts";
import { surfaceImages, surfaceCrop, drawSurfaces } from "./surfaces.mts";

export function worldViewClient(id: string, pkg: string) {
  return `package ${pkg};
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
${planeGeometry}
  private static final Map<String,HudWorldViews> views=new LinkedHashMap<>();
  public interface SectionPass {void ${id}$restoreSections();}
  public static boolean secondaryPass(){return capturing;}
  private static boolean capturing;
${surfaceImages}
  private final net.minecraft.client.multiplayer.ClientLevel level;
  private final Plane screen,window;
  private final Warp warp;
${warpMesh}
  private final net.minecraft.world.phys.AABB bounds;
${viewGrid}
  private final Grid grid;
  private final boolean relative,follow;
${cameraTransition}
  private final Vec3 eye;
  private final double near,far;
${surfaceCrop}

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
${crossingMotion}
  static void clear(){incomingTick=-100;residual=null;views.values().forEach(HudWorldViews::release);views.clear();}
${captureViews(id)}
${drawSurfaces}
}`;
}
