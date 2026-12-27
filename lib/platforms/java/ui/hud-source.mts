import { choicePackets, choiceScreen } from "./choices.mts";
import type { Config } from "../../../project/types.mts";
import { ruleEvents } from "../runtime/rule-events.mts";
import { clientScreen } from "./screen.mts";
import type { ScreenPlan } from "../../../compiler/ui/screen.mts";
import { worldRenderHook, worldRenderSource } from "../render/render-source.mts";
export function javaHudSources(c: Config, target: "fabric" | "neoforge" | "forge", rendering=false, screens:ScreenPlan[]=[], uses:{item:string;fn:string}[]=[], choices=false) {
  const events = ruleEvents(c.id,target,uses,screens.length > 0);
  const neo = target === "neoforge",
    forge = target === "forge",
    pkg = "rimeweave.mod_" + c.id;
  const common = `package ${pkg};
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.level.ServerPlayer;
import java.util.function.Consumer;
${forge ? "import net.minecraftforge.eventbus.api.IEventBus;import net.minecraftforge.network.*;" : neo ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;import net.neoforged.neoforge.network.PacketDistributor;" : "import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;import net.fabricmc.fabric.api.networking.v1.ServerPlayNetworking;"}
public final class HudPackets {
  static Consumer<String> receiver=frame->{};
  public record Frame(String json) implements CustomPacketPayload {
    public static final Type<Frame> TYPE=new Type<>(ResourceLocation.fromNamespaceAndPath("${c.id}","hud"));
    public static final StreamCodec<RegistryFriendlyByteBuf,Frame> CODEC=StreamCodec.of((buf,frame)->buf.writeUtf(frame.json(),65536),buf->new Frame(buf.readUtf(65536)));
    public Type<Frame> type(){return TYPE;}
  }
  ${
    forge
      ? `private static final SimpleChannel CHANNEL=ChannelBuilder.named(Frame.TYPE.id()).networkProtocolVersion(1).simpleChannel();
  public static void register(IEventBus bus){${events.hooks}
    CHANNEL.messageBuilder(Frame.class,NetworkDirection.PLAY_TO_CLIENT).codec(Frame.CODEC).consumerMainThread((packet,context)->receiver.accept(packet.json())).add();
    ${choices ? `CHANNEL.messageBuilder(Reply.class,NetworkDirection.PLAY_TO_SERVER).codec(Reply.CODEC)
      .consumerMainThread((reply,context)->receiveChoice(context.getSender(),reply)).add();` : ""}
    CHANNEL.build();
    net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener((net.minecraftforge.event.RegisterCommandsEvent e)->e.getDispatcher().register(net.minecraft.commands.Commands.literal("rimeweave_${c.id}_hud").requires(source->source.hasPermission(2)).then(net.minecraft.commands.Commands.argument("frame",com.mojang.brigadier.arguments.StringArgumentType.greedyString()).executes(ctx->{send(ctx.getSource().getPlayerOrException(),com.mojang.brigadier.arguments.StringArgumentType.getString(ctx,"frame"));return 1;}))));
  }
  ${choices ? "static void sendReply(Reply reply){CHANNEL.send(reply,PacketDistributor.SERVER.noArg());}" : ""}
  public static void send(ServerPlayer player,String frame){CHANNEL.send(new Frame(frame),player.connection.getConnection());}`
      : neo
      ? `public static void register(IEventBus bus){${events.hooks}bus.addListener(HudPackets::payloads);}
  private static void payloads(RegisterPayloadHandlersEvent event){
    var registrar=event.registrar("1");
    registrar.playToClient(Frame.TYPE,Frame.CODEC,(packet,context)->context.enqueueWork(()->receiver.accept(packet.json())));
    ${choices ? "registrar.playToServer(Reply.TYPE,Reply.CODEC,(reply,context)->receiveChoice(context.player(),reply));" : ""}
  }
  public static void send(ServerPlayer player,String frame){PacketDistributor.sendToPlayer(player,new Frame(frame));}`
      : `public static void register(){${events.hooks}
    PayloadTypeRegistry.playS2C().register(Frame.TYPE,Frame.CODEC);
    ${choices ? `PayloadTypeRegistry.playC2S().register(Reply.TYPE,Reply.CODEC);
    ServerPlayNetworking.registerGlobalReceiver(Reply.TYPE,(reply,context)->receiveChoice(context.player(),reply));` : ""}
  }
  public static void send(ServerPlayer player,String frame){if(ServerPlayNetworking.canSend(player,Frame.TYPE))ServerPlayNetworking.send(player,new Frame(frame));}`
  }
  ${choices ? choicePackets(c.id) : ""}
  ${events.methods}
}`;
  const reset = rendering ? `{frame=null;surfaces.clear();${target==="fabric"?"HudWorldViews.clear();":""}}` : "frame=null";
  const client = `package ${pkg};
import com.google.gson.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.resources.ResourceLocation;
${forge ? "import net.minecraftforge.eventbus.api.IEventBus;import net.minecraftforge.common.MinecraftForge;import net.minecraftforge.client.event.AddGuiOverlayLayersEvent;import net.minecraftforge.client.event.ClientPlayerNetworkEvent;" : neo ? "import net.neoforged.neoforge.common.NeoForge;import net.neoforged.neoforge.client.event.RenderGuiEvent;import net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent;" : "import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;"}
public final class HudClient {
  private static JsonObject frame;
  private static long opened;
  public static void register(${forge ? "IEventBus bus" : ""}){
    ${rendering ? worldRenderHook(target) : ""}
    HudPackets.receiver=HudClient::receive;
    ${
      forge ? `bus.addListener((AddGuiOverlayLayersEvent event)->event.getLayeredDraw().add(ResourceLocation.fromNamespaceAndPath("${c.id}","hud"),(graphics,tick)->render(graphics)));
    MinecraftForge.EVENT_BUS.addListener((ClientPlayerNetworkEvent.LoggingOut event)->${reset});` : neo
        ? `NeoForge.EVENT_BUS.addListener((RenderGuiEvent.Post event)->render(event.getGuiGraphics()));
    NeoForge.EVENT_BUS.addListener((ClientPlayerNetworkEvent.LoggingOut event)->${reset});`
        : `ClientPlayNetworking.registerGlobalReceiver(HudPackets.Frame.TYPE,(packet,context)->context.client().execute(()->receive(packet.json())));
    ClientPlayConnectionEvents.DISCONNECT.register((handler,client)->${reset});
    HudRenderCallback.EVENT.register((graphics,tick)->render(graphics));`
    }
  }
  ${rendering ? worldRenderSource(target==="fabric") : ""}
  ${choices ? choiceScreen(c.id, forge ? "HudPackets.sendReply" : neo ? "net.neoforged.neoforge.network.PacketDistributor.sendToServer" : "ClientPlayNetworking.send") : ""}
  ${screens.length ? clientScreen(c.id, screens) : ""}
  private static void receive(String data){
    JsonElement value=JsonParser.parseString(data);JsonObject next=value.isJsonObject()?value.getAsJsonObject():null;
    ${choices ? 'if(next!=null&&next.has("choiceSession")){var game=Minecraft.getInstance();if(next.has("rows"))game.setScreen(new ChoiceScreen(next));else if(game.screen instanceof ChoiceScreen form&&form.session==number(next,"choiceSession"))form.preview=next.getAsJsonArray("draw");return;}' : ""}
    ${screens.length ? 'if(next!=null&&next.has("screen")){openScreen(next.get("screen").getAsString());return;}' : ""}
    ${rendering && target==="fabric" ? 'if(next!=null&&next.has("worldView")){HudWorldViews.receive(next);return;}' : ""}
    ${rendering ? 'if(next!=null&&next.has("surface")){surface(next);return;}' : ""}
    if(next!=null&&(frame==null||!java.util.Objects.equals(frame.get("id"),next.get("id"))))opened=System.nanoTime();frame=next;
  }
  private static int number(JsonObject obj,String name){return obj.get(name).getAsInt();}
  private static void render(GuiGraphics graphics){
    if(frame==null||Minecraft.getInstance().player==null||Minecraft.getInstance().options.hideGui)return;
    int w=number(frame,"width"),h=number(frame,"height");
    String anchor=frame.get("anchor").getAsString();
    int ox=anchor.endsWith("left")?0:anchor.endsWith("right")?graphics.guiWidth()-w:(graphics.guiWidth()-w)/2;
    int oy=anchor.startsWith("top")?0:anchor.startsWith("bottom")?graphics.guiHeight()-h:(graphics.guiHeight()-h)/2;
    JsonArray offset=frame.getAsJsonArray("offset");ox+=offset.get(0).getAsInt();oy+=offset.get(1).getAsInt();
    UiMotion.draw(graphics,frame.getAsJsonArray("draw"),ox,oy,UiMotion.sample(frame.has("animation")?frame.getAsJsonObject("animation"):null,opened),opened);
  }
}`;
  return { common, client };
}
