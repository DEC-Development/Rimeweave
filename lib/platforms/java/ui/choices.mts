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
  private static void receiveChoice(net.minecraft.world.entity.player.Player sender,Reply reply){
    if(!(sender instanceof ServerPlayer player))return;
    Reply state=forms.get(player);
    if(state!=null&&state.session()==reply.session()&&(state.values()==null||state.values().startsWith("~")))forms.put(player,reply);
  }`;
}

export function choiceScreen(id: string, send: string) {
  return `
  private static final class ChoiceScreen extends net.minecraft.client.gui.screens.Screen {
    private final JsonArray rows;
    private final JsonObject skin;
    private final int ink, labelColor;
    private final int[] selection;
    private final int session;
    private boolean submitted;
    private JsonArray preview;
    private int left,top,w,h;
    ChoiceScreen(JsonObject plan){
      super(net.minecraft.network.chat.Component.literal(plan.get("title").getAsString()));
      skin=plan.getAsJsonObject("skin");
      ink=skin==null?0xffc1ccdd:0xff000000|Integer.parseInt(skin.get("ink").getAsString().substring(1),16);
      labelColor=skin==null?0xffedf4ff:0xff000000|Integer.parseInt(skin.get("label").getAsString().substring(1),16);
      preview=plan.getAsJsonArray("draw");session=number(plan,"choiceSession");rows=plan.getAsJsonArray("rows");selection=new int[rows.size()];
      for(int i=0;i<rows.size();i++)selection[i]=number(row(i),"selected");
    }
    private JsonObject row(int i){return rows.get(i).getAsJsonObject();}
    private JsonArray labels(int i){return row(i).getAsJsonArray("choices");}
    @Override public boolean isPauseScreen(){return false;}
    private void reply(String values){
      if(Minecraft.getInstance().getConnection()!=null)${send}(new HudPackets.Reply(session,values));
    }
    private void select(int row,int value){
      if(selection[row]==value)return;
      selection[row]=value;
      reply("~"+java.util.Arrays.toString(selection));
    }
    private ResourceLocation texture(String name){
      return ResourceLocation.fromNamespaceAndPath("${id}",skin.get(name).getAsString());
    }
    private void button(int x,int y,int span,String label,int row,int value,Runnable click){
      int start=skin==null?x:left+Math.round((x-left)*w/360f);
      int size=skin==null?span:left+Math.round((x-left+span)*w/360f)-start;
      addRenderableWidget(new net.minecraft.client.gui.components.Button(start,y,size,19,net.minecraft.network.chat.Component.literal(label),b->click.run(),message->message.get()){
        @Override public void renderWidget(GuiGraphics g,int mx,int my,float dt){
          boolean selected=row==-2||row>=0&&selection[row]==value,hover=isHoveredOrFocused();
          int ax=getX(),ay=getY(),end=ax+getWidth();
          if(skin!=null){
            var tile=texture(selected?"selected":hover?"hover":"button");
            int width=getWidth();
            g.blit(tile,ax,ay,5,19,0f,0f,5,19,48,19);
            g.blit(tile,ax+5,ay,width-10,19,5f,0f,38,19,48,19);
            g.blit(tile,end-5,ay,5,19,43f,0f,5,19,48,19);
            g.drawCenteredString(ChoiceScreen.this.font,getMessage(),ax+width/2,ay+5,labelColor);
            return;
          }
          int edge=hover?0xfff9cf86:selected?0xff35e3d0:0xff364459;
          g.fill(ax,ay,end,ay+19,edge);
          g.fill(ax+1,ay+1,end-1,ay+18,selected?0xff135352:hover?0xff33445a:0xff1b283b);
          g.drawCenteredString(ChoiceScreen.this.font,getMessage(),ax+getWidth()/2,ay+5,selected?0xff9affea:0xffedf4ff);
        }
      });
    }
    @Override protected void init(){
      w=Math.min(skin==null?372:360,width-8);h=skin==null?68+Math.max(rows.size(),6)*23:202;left=(width-w)/2;top=(height-h)/2;
      for(int i=0;i<rows.size();i++){
        int index=i,x=left+147,y=top+29+i*23,space=w-155,n=labels(i).size();
        if(skin!=null){x=left+146;y=top+30+i*23;space=201;}
        if(n>5){
          button(x,y,27,"−",i,-1,()->select(index,Math.max(0,selection[index]-1)));
          button(x+space-30,y,27,"+",i,-1,()->select(index,Math.min(n-1,selection[index]+1)));
        }else for(int j=0;j<n;j++){
          int value=j;
          button(x+space*j/n,y,space*(j+1)/n-space*j/n-3,labels(i).get(j).getAsString(),i,j,()->select(index,value));
        }
      }
      button(skin==null?left+w-158:left+187,skin==null?top+h-28:top+171,skin==null?67:69,"取消",-1,-1,this::onClose);
      button(skin==null?left+w-86:left+263,skin==null?top+h-28:top+171,skin==null?75:77,"完成",-2,-1,()->{submitted=true;onClose();});
    }
    @Override public void removed(){
      reply(submitted?java.util.Arrays.toString(selection):"");
    }
    @Override public void renderBackground(GuiGraphics g,int mx,int my,float dt){
      if(skin!=null){
        g.fill(0,0,width,height,0x83170e08);
        g.pose().pushPose();
        g.pose().translate(left,top,0);
        g.pose().scale(w/360f,1,1);
        g.blit(texture("background"),0,0,360,202,0f,0f,360,202,360,202);
        g.drawString(font,title,229-font.width(title)/2,11,ink,false);
        for(int i=0;i<rows.size();i++){
          int y=35+i*23;
          String name=row(i).get("label").getAsString();
          g.drawString(font,name,126-font.width(name)/2,y,ink,false);
          if(labels(i).size()>5){
            String value=labels(i).get(selection[i]).getAsString();
            g.drawString(font,value,245-font.width(value)/2,y,ink,false);
          }
        }
        UiMotion.draw(g,preview,8,29,UiMotion.sample(null,0L),0L);
        g.pose().popPose();
        return;
      }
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
}
