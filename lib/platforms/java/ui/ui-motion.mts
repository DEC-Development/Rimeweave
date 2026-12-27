import type { Config } from "../../../project/types.mts";

/** Client counterpart of sdk/ui/animation.mts. */
export function javaUiMotion(c: Config) {
  return `package rimeweave.mod_${c.id};
import com.google.gson.*;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.Minecraft;
import net.minecraft.resources.ResourceLocation;
final class UiMotion {
  record Frame(float opacity,int x,int y) {}
  static Frame sample(JsonObject animation,long start){
    if(animation==null)return new Frame(1,0,0);
    double duration=animation.get("duration").getAsDouble(),elapsed=Math.max(0,(System.nanoTime()-start)/50_000_000.0);
    double t=animation.has("repeat")&&animation.get("repeat").getAsString().equals("loop")?(elapsed%duration)/duration:Math.min(1,elapsed/duration);
    if(animation.has("easing"))t=switch(animation.get("easing").getAsString()){
      case "easeIn" -> t*t;case "easeOut" -> 1-(1-t)*(1-t);case "easeInOut" -> t<.5?2*t*t:1-2*(1-t)*(1-t);default -> t;};
    float alpha=1;int x=0,y=0;
    if(animation.has("opacity")){JsonArray a=animation.getAsJsonArray("opacity");alpha=(float)mix(a.get(0).getAsDouble(),a.get(1).getAsDouble(),t);}
    if(animation.has("offset")){JsonArray points=animation.getAsJsonArray("offset"),a=points.get(0).getAsJsonArray(),b=points.get(1).getAsJsonArray();x=(int)Math.round(mix(a.get(0).getAsDouble(),b.get(0).getAsDouble(),t));y=(int)Math.round(mix(a.get(1).getAsDouble(),b.get(1).getAsDouble(),t));}
    return new Frame(alpha,x,y);
  }
  static double mix(double a,double b,double t){return a+(b-a)*t;}
  static int color(JsonObject node,float opacity){String hex=node.get("color").getAsString().substring(1);long value=Long.parseLong(hex,16);int rgba=hex.length()==6?(int)(0xff000000L|value):(int)((value&255)<<24|value>>>8);return (rgba&0xffffff)|(Math.round(((rgba>>>24)&255)*opacity)<<24);}
  static int number(JsonObject node,String key){return node.get(key).getAsInt();}
  // GuiGraphics clips in screen coordinates, even when the panel has its own origin and scale.
  private static void clipBounds(GuiGraphics g,int x,int y,int right,int bottom){
    var pose=g.pose().last().pose();
    g.enableScissor(Math.round(pose.m30()+x*pose.m00()),Math.round(pose.m31()+y*pose.m11()),
                    Math.round(pose.m30()+right*pose.m00()),Math.round(pose.m31()+bottom*pose.m11()));
  }
  static void draw(GuiGraphics g,JsonArray nodes,int ox,int oy,Frame motion){
    draw(g,nodes,ox,oy,motion,0L);
  }
  static void draw(GuiGraphics g,JsonArray nodes,int ox,int oy,Frame parent,long startedAt){
    var font=Minecraft.getInstance().font;
    for(JsonElement element:nodes){JsonObject n=element.getAsJsonObject();
      Frame motion=parent;
      if(startedAt!=0L && n.has("animation")){
        Frame local=sample(n.getAsJsonObject("animation"),startedAt);
        motion=new Frame(parent.opacity()*local.opacity(),parent.x()+local.x(),parent.y()+local.y());
      }
      int x=ox+motion.x()+number(n,"x"),y=oy+motion.y()+number(n,"y"),w=number(n,"width"),h=number(n,"height");
      if(n.has("opacity"))motion=new Frame(motion.opacity()*n.get("opacity").getAsFloat(),motion.x(),motion.y());
      if(motion.opacity()<=0)continue;
      boolean clipped=n.has("clip");
      if(clipped){
        JsonObject clip=n.getAsJsonObject("clip");
        double f=clip.get("fraction").getAsDouble();
        if(f<=0)continue;
        int dx=(int)Math.round(w*f),dy=(int)Math.round(h*f);
        switch(clip.get("from").getAsString()){
          case "right" -> clipBounds(g,x+w-dx,y,x+w,y+h);
          case "bottom" -> clipBounds(g,x,y+h-dy,x+w,y+h);
          case "top" -> clipBounds(g,x,y,x+w,y+dy);
          default -> clipBounds(g,x,y,x+dx,y+h);
        }
      }
      try { switch(n.get("kind").getAsString()){
        case "rect" -> g.fill(x,y,x+w,y+h,color(n,motion.opacity()));
        case "image" -> {g.setColor(1,1,1,motion.opacity());try{g.blit(ResourceLocation.fromNamespaceAndPath("${c.id}",n.get("texture").getAsString()),x,y,w,h,0f,0f,w,h,w,h);}finally{g.setColor(1,1,1,1);}}
        case "text" -> {String text=n.get("text").getAsString(),align=n.get("align").getAsString();int start=align.equals("center")?x+(w-font.width(text))/2:align.equals("right")?x+w-font.width(text):x;int tint=color(n,motion.opacity());if((tint>>>24)>3){clipBounds(g,x,y,x+w,y+h);g.drawString(font,text,start,y+(h-font.lineHeight)/2,tint,n.get("shadow").getAsBoolean());g.disableScissor();}}
      }} finally {if(clipped)g.disableScissor();}
    }
  }
}`;
}
