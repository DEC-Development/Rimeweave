import type { ScreenPlan } from "../../../compiler/ui/screen.mts";

export function clientScreen(namespace: string, plans: ScreenPlan[]) {
  const entries = plans.map((p) => {
    const chunks = JSON.stringify(p)
      .match(/[\s\S]{1,12000}/gu)!
      .map((s) => JSON.stringify(s));
    return 'JsonParser.parseString(String.join("",' + chunks.join(",") + ")).getAsJsonObject()";
  });
  return `
  private static final JsonObject[] screens={${entries.join(",")}};
  private static void openScreen(String id) {
    Minecraft game=Minecraft.getInstance();
    for(JsonObject plan:screens)if(id.equals(plan.get("id").getAsString())){
      game.execute(()->{if(game.player!=null)game.setScreen(new InteractiveScreen(plan));});
      return;
    }
  }

  private static final class InteractiveScreen extends net.minecraft.client.gui.screens.Screen {
    private final JsonObject plan;
    private final java.util.List<Integer> path=new java.util.ArrayList<>();
    private final int w,h,radius;
    private final long openedAt=System.nanoTime();
    private JsonObject held;
    private long pressedAt;
    private double lastX,lastY;
    private final long[] selectedAt=new long[10];
    private boolean dragging;
    private String status;

    InteractiveScreen(JsonObject plan){
      super(net.minecraft.network.chat.Component.literal(plan.get("title").getAsString()));
      this.plan=plan;
      w=number(plan,"width");h=number(plan,"height");
      radius=number(plan,"radius");
      status=title.getString();
    }

    private int left(){return (width-w)/2;}
    private int top(){return (height-h)/2;}
    @Override public boolean isPauseScreen(){return false;}
    @Override public boolean mouseClicked(double x,double y,int button){
      if(button!=0)return false;
      for(JsonElement el:plan.getAsJsonArray("widgets")){
        JsonObject widget=el.getAsJsonObject();
        int ax=left()+number(widget,"x"),ay=top()+number(widget,"y");
        if(widget.has("pressed")&&x>=ax&&y>=ay&&x<ax+number(widget,"width")&&y<ay+number(widget,"height")){
          held=widget;pressedAt=System.nanoTime();return true;
        }
      }
      if(!plan.has("grid"))return false;
      JsonObject grid=plan.getAsJsonObject("grid");
      int gx=left()+number(grid,"x"),gy=top()+number(grid,"y"),size=number(grid,"size");
      if(x<gx||x>=gx+size||y<gy||y>=gy+size)return false;
      dragging=true;
      path.clear();
      status="松开提交";
      lastX=x-left();lastY=y-top();
      trace(lastX,lastY);
      return true;
    }
    @Override public boolean mouseDragged(double x,double y,int button,double dx,double dy){
      if(!dragging||button!=0)return false;
      trace(x-left(),y-top());
      return true;
    }
    @Override public boolean mouseReleased(double x,double y,int button){
      if(button==0 && held!=null){held=null;return true;}
      if(!dragging||button!=0)return false;
      trace(x-left(),y-top());
      dragging=false;
      JsonArray sequence=plan.getAsJsonArray("sequence");
      boolean match=path.size()==sequence.size();
      for(int i=0;match && i<path.size();i++)match=path.get(i)==sequence.get(i).getAsInt();
      status=match?"已解锁":"图案错误，重新画";
      return true;
    }

    private void select(int id){
      path.add(id);
      selectedAt[id]=System.nanoTime();
    }
    private void trace(double x,double y){
      double dx=x-lastX,dy=y-lastY,length=dx*dx+dy*dy;
      java.util.TreeMap<Double,Integer> hits=new java.util.TreeMap<>();
      for(JsonElement el:plan.getAsJsonArray("points")){
        JsonObject p=el.getAsJsonObject();
        int id=number(p,"id");
        if(path.contains(id))continue;
        double px=number(p,"x")-lastX,py=number(p,"y")-lastY;
        double t=length==0?0:Math.clamp((px*dx+py*dy)/length,0.0,1.0);
        if(Math.hypot(px-t*dx,py-t*dy)<=radius)hits.put(t,id);
      }
      for(int id:hits.values()){
        if(path.contains(id))continue;
        if(!path.isEmpty()){
          int via=number(edge(path.getLast(),id),"via");
          if(via!=0&&!path.contains(via))select(via);
        }
        select(id);
      }
      lastX=x;lastY=y;
    }
    private JsonObject edge(int a,int b){
      for(JsonElement el:plan.getAsJsonArray("edges")){
        JsonObject e=el.getAsJsonObject();
        if(number(e,"a")==Math.min(a,b)&&number(e,"b")==Math.max(a,b))return e;
      }
      throw new IllegalStateException("Missing pattern edge");
    }
    private void image(GuiGraphics g,String texture,JsonObject p,int w,int h){
      g.blit(ResourceLocation.fromNamespaceAndPath("${namespace}",texture+".png"),
        left()+number(p,"x")-w/2,top()+number(p,"y")-h/2,w,h,0f,0f,w,h,w,h);
    }
    @Override public void render(GuiGraphics g,int mx,int my,float delta){
      g.fill(left()-10,top()-23,left()+w+10,top()+h+22,0xf2091b2b);
      g.drawCenteredString(font,status,width/2,top()-14,0xffffdf99);
      for(JsonElement el:plan.getAsJsonArray("widgets")){
        JsonObject widget=el.getAsJsonObject();
        JsonObject face=widget.getAsJsonObject(held==widget?"pressed":"idle");
        UiMotion.draw(g,face.getAsJsonArray("draw"),left()+number(widget,"x"),top()+number(widget,"y"),
          UiMotion.sample(face.getAsJsonObject("animation"),held==widget?pressedAt:openedAt),held==widget?pressedAt:openedAt);
      }
      for(int i=1;i<path.size();i++){
        JsonObject line=edge(path.get(i-1),path.get(i));
        image(g,line.get("texture").getAsString(),line,number(line,"width"),number(line,"height"));
      }
      for(JsonElement el:plan.getAsJsonArray("points")){
        JsonObject p=el.getAsJsonObject();
        int id=number(p,"id");
        boolean active=path.contains(id);
        JsonObject dot=plan.getAsJsonArray("dots").get(id-1).getAsJsonObject();
        JsonObject face=dot.getAsJsonObject(active?"selected":"idle");
        UiMotion.draw(g,face.getAsJsonArray("draw"),left()+number(p,"x")-number(face,"width")/2,
          top()+number(p,"y")-number(face,"height")/2,UiMotion.sample(face.getAsJsonObject("animation"),active?selectedAt[id]:openedAt),active?selectedAt[id]:openedAt);
      }

    }
  }
  `;
}
