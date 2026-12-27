import type { Fog } from "../../../../sdk/worldgen.mts";

const float = (value: number, field: string) => {
  if (!Number.isFinite(Math.fround(value))) throw Error("Invalid Java fog " + field);
  return `${Math.fround(value)}f`;
};

function range(value: Fog["air"] | undefined): string {
  if (!value) return "null";
  const color = /^#?([0-9a-f]{6})$/i.exec(value.color)?.[1];
  if (!color || value.end < value.start) throw Error("Invalid Java fog range");
  return `new Range(${[0, 2, 4].map(i => `0x${color.slice(i, i + 2)}/255f`).join(",")},${float(value.start, "start")},${float(value.end, "end")})`;
}

function transition(value: NonNullable<Fog["water"]>["transition"]): string {
  if (!value) return "null";
  const { initialDistance, initialFraction, halfwaySeconds, halfwayFraction, durationSeconds } = value;
  if (initialDistance < 0 || initialFraction < 0 || initialFraction > halfwayFraction || halfwayFraction > 1 ||
      halfwaySeconds < 0 || durationSeconds < halfwaySeconds) throw Error("Invalid Java water fog transition");
  return `new Transition(${[initialDistance, initialFraction, halfwaySeconds, halfwayFraction, durationSeconds].map(value => float(value, "transition")).join(",")})`;
}

export function javaFogSources(id: string, fogs: readonly Fog[], target: "fabric" | "neoforge" | "forge") {
  if (!fogs.length) return undefined;
  const pkg = "rimeweave.mod_" + id;
  const fabric = target === "fabric";
  const forge = target === "forge";
  const loader = forge ? "net.minecraftforge" : "net.neoforged.neoforge";
  const eventBus = forge ? "MinecraftForge" : "NeoForge";
  const definitions = fogs.map(fog => `Map.entry(${JSON.stringify(id + ":" + fog.id)},new Fog(${range(fog.air)},${range(fog.weather)},${range(fog.water)},${transition(fog.water?.transition)}))`).join(",\n    ");
  const packets = `package ${pkg};
import java.util.*;
import java.util.function.Consumer;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
${fabric ? `import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;
import net.fabricmc.fabric.api.networking.v1.ServerPlayNetworking;` : forge ? `import net.minecraftforge.eventbus.api.IEventBus;
import net.minecraftforge.network.*;` : `import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.network.PacketDistributor;
import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;`}

public final class FogPackets {
  public record Range(float red,float green,float blue,float start,float end) {}
  record Transition(float initialDistance,float initialFraction,float halfwaySeconds,float halfwayFraction,float durationSeconds) {}
  record Fog(Range air,Range weather,Range water,Transition transition) {}
  static final Map<String,Fog> FOGS=Map.ofEntries(
    ${definitions}
  );
  static Consumer<Frame> receiver=frame->{};
  // The player's connection survives respawn and dimension changes.
  private static final Map<ServerGamePacketListenerImpl,LinkedHashMap<String,String>> layers=new WeakHashMap<>();
  private static final Frame CLEAR=new Frame("","");

  public record Frame(String air,String water) implements CustomPacketPayload {
    public static final Type<Frame> TYPE=new Type<>(ResourceLocation.fromNamespaceAndPath("${id}","fog"));
    public static final StreamCodec<RegistryFriendlyByteBuf,Frame> CODEC=StreamCodec.of(
      (buf,frame)->{buf.writeUtf(frame.air());buf.writeUtf(frame.water());},
      buf->new Frame(buf.readUtf(),buf.readUtf()));
    public Type<Frame> type(){return TYPE;}
  }

  ${fabric ? `public static void register(){PayloadTypeRegistry.playS2C().register(Frame.TYPE,Frame.CODEC);}
  private static void send(ServerPlayer player,Frame frame){ServerPlayNetworking.send(player,frame);}` : forge ? `private static final SimpleChannel CHANNEL=ChannelBuilder.named(Frame.TYPE.id()).networkProtocolVersion(1).simpleChannel();
  public static void register(IEventBus bus){
    CHANNEL.messageBuilder(Frame.class,NetworkDirection.PLAY_TO_CLIENT).codec(Frame.CODEC)
      .consumerMainThread((packet,context)->receiver.accept(packet)).add();
    CHANNEL.build();
  }
  private static void send(ServerPlayer player,Frame frame){CHANNEL.send(frame,player.connection.getConnection());}` : `public static void register(IEventBus bus){bus.addListener(FogPackets::payloads);}
  private static void payloads(RegisterPayloadHandlersEvent event){
    event.registrar("1").playToClient(Frame.TYPE,Frame.CODEC,(packet,context)->context.enqueueWork(()->receiver.accept(packet)));
  }
  private static void send(ServerPlayer player,Frame frame){PacketDistributor.sendToPlayer(player,frame);}`}

  public static void set(ServerPlayer player,String layer,String fog){
    if(layer==null||!layer.matches("[a-z][a-z0-9_]*"))throw new IllegalArgumentException("Invalid fog layer: "+layer);
    if(fog!=null&&!FOGS.containsKey(fog))throw new IllegalArgumentException("Unknown fog: "+fog);
    var stack=layers.get(player.connection);
    if(Objects.equals(fog,stack==null?null:stack.get(layer)))return;
    ${fabric ? 'if(!ServerPlayNetworking.canSend(player,Frame.TYPE))throw new IllegalStateException("Client does not support fog sync");' : ''}
    Frame previous=effective(stack);
    if(stack==null){stack=new LinkedHashMap<>();layers.put(player.connection,stack);}
    stack.remove(layer);
    if(fog!=null)stack.put(layer,fog);
    if(stack.isEmpty())layers.remove(player.connection);
    Frame next=effective(stack);
    if(!next.equals(previous))send(player,next);
  }

  private static Frame effective(LinkedHashMap<String,String> stack){
    if(stack==null||stack.isEmpty())return CLEAR;
    String water="";
    for(String fog:stack.reversed().values()){
      if(FOGS.get(fog).water()!=null){water=fog;break;}
    }
    return new Frame(stack.lastEntry().getValue(),water);
  }
}`;
  const client = `package ${pkg};
import net.minecraft.Util;
import net.minecraft.client.Camera;
import net.minecraft.client.Minecraft;
import net.minecraft.util.Mth;
import net.minecraft.world.effect.MobEffects;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.level.material.FogType;
import ${pkg}.FogPackets.Range;
import ${pkg}.FogPackets.Fog;
${fabric ? `import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;` : `import com.mojang.blaze3d.shaders.FogShape;
import ${loader}.client.event.ClientPlayerNetworkEvent;
import ${loader}.client.event.ViewportEvent;
import ${loader}.common.${eventBus};`}

public final class FogClient {
  private static Fog air;
  private static Fog water;
  private static Fog wetFog;
  private static long submergedSince;

  public static void register(){
    ${fabric ? `ClientPlayNetworking.registerGlobalReceiver(FogPackets.Frame.TYPE,(packet,context)->receive(packet));
    ClientPlayConnectionEvents.DISCONNECT.register((handler,client)->clear());` : `FogPackets.receiver=FogClient::receive;
    ${eventBus}.EVENT_BUS.addListener((ClientPlayerNetworkEvent.LoggingOut event)->clear());
    ${eventBus}.EVENT_BUS.addListener(FogClient::color);
    ${eventBus}.EVENT_BUS.addListener(FogClient::distance);`}
  }
  private static void receive(FogPackets.Frame frame){
    air=FogPackets.FOGS.get(frame.air());
    water=FogPackets.FOGS.get(frame.water());
    if(wetFog!=water)wetFog=null;
  }
  private static void clear(){air=null;water=null;wetFog=null;}

  public static Range current(Camera camera,float partialTick){
    FogType medium=camera.getFluidInCamera();
    if(medium!=FogType.WATER)wetFog=null;
    if(camera.getEntity() instanceof LivingEntity entity &&
        (entity.hasEffect(MobEffects.BLINDNESS)||entity.hasEffect(MobEffects.DARKNESS)))return null;
    if(medium==FogType.WATER)return waterRange();
    if(medium!=FogType.NONE||air==null)return null;
    var level=Minecraft.getInstance().level;
    if(air.weather()==null||level==null)return air.air();
    float rain=level.getRainLevel(partialTick);
    if(rain<=0)return air.air();
    if(rain>=1)return air.weather();
    Range clear=air.air(), weather=air.weather();
    return new Range(Mth.lerp(rain,clear.red(),weather.red()),Mth.lerp(rain,clear.green(),weather.green()),
      Mth.lerp(rain,clear.blue(),weather.blue()),Mth.lerp(rain,clear.start(),weather.start()),Mth.lerp(rain,clear.end(),weather.end()));
  }

  private static Range waterRange(){
    if(water==null)return null;
    Range range=water.water();
    var fade=water.transition();
    if(fade==null)return range;
    long now=Util.getMillis();
    if(wetFog!=water){wetFog=water;submergedSince=now;}
    float elapsed=(now-submergedSince)/1000f;
    if(elapsed>=fade.durationSeconds())return range;
    float fraction=elapsed<fade.halfwaySeconds()
      ? Mth.lerp(elapsed/fade.halfwaySeconds(),fade.initialFraction(),fade.halfwayFraction())
      : Mth.lerp((elapsed-fade.halfwaySeconds())/(fade.durationSeconds()-fade.halfwaySeconds()),fade.halfwayFraction(),1f);
    return new Range(range.red(),range.green(),range.blue(),Mth.lerp(fraction,0f,range.start()),
      Mth.lerp(fraction,fade.initialDistance(),range.end()));
  }
  ${fabric ? '' : `private static void color(ViewportEvent.ComputeFogColor event){
    Range fog=current(event.getCamera(),(float)event.getPartialTick());
    if(fog==null)return;
    event.setRed(fog.red());event.setGreen(fog.green());event.setBlue(fog.blue());
  }
  private static void distance(ViewportEvent.RenderFog event){
    Range fog=current(event.getCamera(),(float)event.getPartialTick());
    if(fog==null)return;
    event.setNearPlaneDistance(fog.start());event.setFarPlaneDistance(fog.end());
    event.setFogShape(FogShape.SPHERE);
    event.setCanceled(true);
  }`}
}`;
  if (!fabric) return { packets, client };
  const mixin = `package ${pkg}.mixin.fog;
import ${pkg}.FogClient;
import com.mojang.blaze3d.shaders.FogShape;
import com.mojang.blaze3d.systems.RenderSystem;
import net.minecraft.client.Camera;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.renderer.FogRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(FogRenderer.class)
public abstract class FogRendererMixin {
  @Shadow private static float fogRed;
  @Shadow private static float fogGreen;
  @Shadow private static float fogBlue;

  @Inject(method="setupColor",at=@At("TAIL"))
  private static void rwColor(Camera camera,float partialTick,ClientLevel level,int viewDistance,float skyDarkness,CallbackInfo ci){
    var fog=FogClient.current(camera,partialTick);
    if(fog==null)return;
    fogRed=fog.red();fogGreen=fog.green();fogBlue=fog.blue();
    RenderSystem.clearColor(fogRed,fogGreen,fogBlue,0f);
  }
  @Inject(method="setupFog",at=@At("TAIL"))
  private static void rwDistance(Camera camera,FogRenderer.FogMode mode,float viewDistance,boolean thickFog,float partialTick,CallbackInfo ci){
    var fog=FogClient.current(camera,partialTick);
    if(fog==null)return;
    RenderSystem.setShaderFogStart(fog.start());
    RenderSystem.setShaderFogEnd(fog.end());
    RenderSystem.setShaderFogShape(FogShape.SPHERE);
  }
}`;
  return { packets, client, fabric: { mixin, name: id + ".fog.mixins.json", config: {
    required: true,
    minVersion: "0.8",
    package: pkg + ".mixin.fog",
    compatibilityLevel: "JAVA_21",
    client: ["FogRendererMixin"],
    injectors: { defaultRequire: 1 },
  } } };
}
