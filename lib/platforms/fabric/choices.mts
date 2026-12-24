// A form is issued to one connection. Only the indices of the offered choices come back.
export function choicePackets(id: string) {
  return `
  public record Reply(int session,String values) implements CustomPacketPayload {
    public static final Type<Reply> TYPE=new Type<>(ResourceLocation.fromNamespaceAndPath("${id}","choice_reply"));
    public static final StreamCodec<RegistryFriendlyByteBuf,Reply> CODEC=StreamCodec.of(
      (buf,p)->{buf.writeInt(p.session());buf.writeUtf(p.values(),256);},buf->new Reply(buf.readInt(),buf.readUtf(256)));
    public Type<Reply> type(){return TYPE;}
  }
  private static final java.util.Map<ServerPlayer,Reply> forms=new java.util.WeakHashMap<>();
  private static int sequence;
  static void openChoices(ServerPlayer player,com.google.gson.JsonObject args){
    int session=++sequence;
    forms.put(player,new Reply(session,null));
    args.addProperty("choiceSession",session);
    send(player,args.toString());
  }
  static void previewChoices(ServerPlayer player,com.google.gson.JsonObject args){
    var state=forms.get(player);if(state==null)return;
    args.addProperty("choiceSession",state.session());send(player,args.toString());
  }
  static String readChoices(ServerPlayer player){
    Reply state=forms.get(player);
    if(state==null)return "";
    if(state.values()!=null){if(state.values().startsWith("~"))forms.put(player,new Reply(state.session(),null));else forms.remove(player);}
    return state.values();
  }
  private static void registerChoices(){
    PayloadTypeRegistry.playC2S().register(Reply.TYPE,Reply.CODEC);
    ServerPlayNetworking.registerGlobalReceiver(Reply.TYPE,(reply,ctx)->{
      var player=ctx.player();
      Reply state=forms.get(player);
      if(state!=null&&state.session()==reply.session()&&(state.values()==null||state.values().startsWith("~")))forms.put(player,reply);
    });
  }`;
}

export const choiceScreen = `
  private static final class ChoiceScreen extends net.minecraft.client.gui.screens.Screen {
    private final JsonArray rows;
    private final int[] selection;
    private final int session;
    private boolean submitted;
    private JsonArray preview;
    private int left,top,w,h;
    ChoiceScreen(JsonObject plan){
      super(net.minecraft.network.chat.Component.literal(plan.get("title").getAsString()));
      preview=plan.getAsJsonArray("draw");session=number(plan,"choiceSession");rows=plan.getAsJsonArray("rows");selection=new int[rows.size()];
      for(int i=0;i<rows.size();i++)selection[i]=number(row(i),"selected");
    }
    private JsonObject row(int i){return rows.get(i).getAsJsonObject();}
    private JsonArray labels(int i){return row(i).getAsJsonArray("choices");}
    @Override public boolean isPauseScreen(){return false;}
    private void select(int row,int value){
      if(selection[row]==value)return;
      selection[row]=value;
      ClientPlayNetworking.send(new HudPackets.Reply(session,"~"+java.util.Arrays.toString(selection)));
    }
    private void button(int x,int y,int span,String label,int row,int value,Runnable click){
      addRenderableWidget(new net.minecraft.client.gui.components.Button(x,y,span,19,net.minecraft.network.chat.Component.literal(label),b->click.run(),message->message.get()){
        @Override public void renderWidget(GuiGraphics g,int mx,int my,float dt){
          boolean selected=row==-2||row>=0&&selection[row]==value,hover=isHoveredOrFocused();
          int ax=getX(),ay=getY(),end=ax+getWidth();
          int edge=hover?0xfff9cf86:selected?0xff35e3d0:0xff364459;
          g.fill(ax,ay,end,ay+19,edge);
          g.fill(ax+1,ay+1,end-1,ay+18,selected?0xff135352:hover?0xff33445a:0xff1b283b);
          g.drawCenteredString(ChoiceScreen.this.font,getMessage(),ax+getWidth()/2,ay+5,selected?0xff9affea:0xffedf4ff);
        }
      });
    }
    @Override protected void init(){
      w=Math.min(372,width-8);h=68+Math.max(rows.size(),6)*23;left=(width-w)/2;top=(height-h)/2;
      for(int i=0;i<rows.size();i++){
        int index=i,x=left+147,y=top+29+i*23,space=w-155,n=labels(i).size();
        if(n>5){
          button(x,y,27,"−",i,-1,()->select(index,Math.max(0,selection[index]-1)));
          button(x+space-30,y,27,"+",i,-1,()->select(index,Math.min(n-1,selection[index]+1)));
        }else for(int j=0;j<n;j++){
          int value=j;
          button(x+space*j/n,y,space*(j+1)/n-space*j/n-3,labels(i).get(j).getAsString(),i,j,()->select(index,value));
        }
      }
      button(left+w-158,top+h-28,67,"取消",-1,-1,this::onClose);
      button(left+w-86,top+h-28,75,"完成",-2,-1,()->{submitted=true;onClose();});
    }
    @Override public void removed(){
      if(Minecraft.getInstance().getConnection()!=null)ClientPlayNetworking.send(new HudPackets.Reply(session,submitted?java.util.Arrays.toString(selection):""));
    }
    @Override public void renderBackground(GuiGraphics g,int mx,int my,float dt){
      g.fill(0,0,width,height,0x80040a16);
      g.fill(left-2,top-2,left+w+2,top+h+2,0xff070b15);
      g.fill(left-1,top-1,left+w+1,top+h+1,0xff465570);
      g.fill(left,top,left+w,top+h,0xff111a2a);
      g.fill(left,top,left+w,top+22,0xff1a293c);
      g.fill(left,top,left+3,top+22,0xff43e6da);
      g.drawString(font,title,left+10,top+7,0xffd7fefa,false);
      g.drawString(font,"ESC",left+w-31,top+7,0xff9eafca,false);
      g.fill(left+8,top+29,left+98,top+h-40,0xff0a1120);
      UiMotion.draw(g,preview,left+8,top+29,UiMotion.sample(null,0L),0L);
      for(int i=0;i<rows.size();i++){
        int y=top+29+i*23;
        g.drawString(font,row(i).get("label").getAsString(),left+106,y+5,0xffc1ccdd,false);
        if(labels(i).size()>5)g.drawCenteredString(font,labels(i).get(selection[i]).getAsString(),left+147+(w-158)/2,y+5,0xffffcc66);
      }
      g.fill(left+9,top+h-35,left+w-10,top+h-34,0xff29394c);
    }
  }`;
