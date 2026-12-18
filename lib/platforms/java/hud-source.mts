import type { Config } from "../../project/types.mts";
export function javaHudSources(c: Config, target: "fabric" | "neoforge") {
  const neo = target === "neoforge",
    pkg = "rimeweave.mod_" + c.id;
  const common = `package ${pkg};
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.level.ServerPlayer;
import java.util.function.Consumer;
${neo ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;import net.neoforged.neoforge.network.PacketDistributor;" : "import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;import net.fabricmc.fabric.api.networking.v1.ServerPlayNetworking;"}
public final class HudPackets {
  static Consumer<String> receiver=frame->{};
  public record Frame(String json) implements CustomPacketPayload {
    public static final Type<Frame> TYPE=new Type<>(ResourceLocation.fromNamespaceAndPath("${c.id}","hud"));
    public static final StreamCodec<RegistryFriendlyByteBuf,Frame> CODEC=StreamCodec.of((buf,frame)->buf.writeUtf(frame.json(),65536),buf->new Frame(buf.readUtf(65536)));
    public Type<Frame> type(){return TYPE;}
  }
  ${
    neo
      ? `public static void register(IEventBus bus){bus.addListener(HudPackets::payloads);}
  private static void payloads(RegisterPayloadHandlersEvent event){event.registrar("1").playToClient(Frame.TYPE,Frame.CODEC,(packet,context)->context.enqueueWork(()->receiver.accept(packet.json())));}
  public static void send(ServerPlayer player,String frame){PacketDistributor.sendToPlayer(player,new Frame(frame));}`
      : `public static void register(){PayloadTypeRegistry.playS2C().register(Frame.TYPE,Frame.CODEC);}
  public static void send(ServerPlayer player,String frame){if(ServerPlayNetworking.canSend(player,Frame.TYPE))ServerPlayNetworking.send(player,new Frame(frame));}`
  }
}`;
  const client = `package ${pkg};
import com.google.gson.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.resources.ResourceLocation;
${neo ? "import net.neoforged.neoforge.common.NeoForge;import net.neoforged.neoforge.client.event.RenderGuiEvent;import net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent;" : "import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;"}
public final class HudClient {
  private static JsonObject frame;
  public static void register(){
    HudPackets.receiver=HudClient::receive;
    ${
      neo
        ? `NeoForge.EVENT_BUS.addListener((RenderGuiEvent.Post event)->render(event.getGuiGraphics()));
    NeoForge.EVENT_BUS.addListener((ClientPlayerNetworkEvent.LoggingOut event)->frame=null);`
        : `ClientPlayNetworking.registerGlobalReceiver(HudPackets.Frame.TYPE,(packet,context)->context.client().execute(()->receive(packet.json())));
    ClientPlayConnectionEvents.DISCONNECT.register((handler,client)->frame=null);
    HudRenderCallback.EVENT.register((graphics,tick)->render(graphics));`
    }
  }
  private static void receive(String data){
    JsonElement value=JsonParser.parseString(data);frame=value.isJsonObject()?value.getAsJsonObject():null;
  }
  private static int number(JsonObject obj,String name){return obj.get(name).getAsInt();}
  private static int color(JsonObject obj){
    String hex=obj.get("color").getAsString().substring(1);
    long rgba=Long.parseLong(hex,16);
    return hex.length()==6?(int)(0xff000000L|rgba):(int)((rgba&255)<<24|rgba>>>8);
  }
  private static void render(GuiGraphics graphics){
    if(frame==null||Minecraft.getInstance().player==null||Minecraft.getInstance().options.hideGui)return;
    int w=number(frame,"width"),h=number(frame,"height");
    String anchor=frame.get("anchor").getAsString();
    int ox=anchor.endsWith("left")?0:anchor.endsWith("right")?graphics.guiWidth()-w:(graphics.guiWidth()-w)/2;
    int oy=anchor.startsWith("top")?0:anchor.startsWith("bottom")?graphics.guiHeight()-h:(graphics.guiHeight()-h)/2;
    JsonArray offset=frame.getAsJsonArray("offset");ox+=offset.get(0).getAsInt();oy+=offset.get(1).getAsInt();
    var font=Minecraft.getInstance().font;
    for(JsonElement element:frame.getAsJsonArray("draw")){
      JsonObject node=element.getAsJsonObject();
      int x=ox+number(node,"x"),y=oy+number(node,"y"),width=number(node,"width"),height=number(node,"height");
      switch(node.get("kind").getAsString()){
        case "rect" -> graphics.fill(x,y,x+width,y+height,color(node));
        case "image" -> graphics.blit(ResourceLocation.fromNamespaceAndPath("${c.id}",node.get("texture").getAsString()),x,y,width,height,0f,0f,width,height,width,height);
        case "text" -> {
          String value=node.get("text").getAsString(),align=node.get("align").getAsString();
          int start=align.equals("center")?x+(width-font.width(value))/2:align.equals("right")?x+width-font.width(value):x;
          graphics.enableScissor(x,y,x+width,y+height);
          graphics.drawString(font,value,start,y+(height-font.lineHeight)/2,color(node),node.get("shadow").getAsBoolean());
          graphics.disableScissor();
        }
      }
    }
  }
}`;
  return { common, client };
}
