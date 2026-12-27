import type { Config } from "../../../project/types.mts";
import type { PlayerAnimation } from "../../../../sdk/motion.mts";
import { compilePlayerClips, playerBones, playerModelBones } from "../../../compiler/entities/player-animation.mts";
import { javaAnimation } from "./entity-animation.mts";

export function javaPlayerMotionSources(
  c: Config,
  animations: readonly PlayerAnimation[],
  target: "fabric" | "neoforge" | "forge",
) {
  if (!animations.length) return undefined;
  const { entity, bones, assets } = compilePlayerClips(c, animations);
  const pkg = "rimeweave.mod_" + c.id;
  const neo = target === "neoforge";
  const forge = target === "forge";
  const names = new Map<string, number>(playerBones.map((name, index) => [name, index]));
  const part = (name: (typeof playerBones)[number]) => `part${names.get(name)}`;
  const compiled = javaAnimation(
    c,
    entity,
    names,
    assets,
    [],
    [],
    bones,
    animations.map((a) => a.id),
  );
  const ids = animations.map((a) => JSON.stringify(a.id)).join(",");
  const durationCases = animations
    .map(
      (a) =>
        `case ${JSON.stringify(a.id)} -> ${a.clip.repeat === "once" ? a.clip.duration + "f" : "Float.POSITIVE_INFINITY"};`,
    )
    .join("");
  const packet = `package ${pkg};
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.level.ServerPlayer;
import java.util.*;
${forge ? "import net.minecraftforge.eventbus.api.IEventBus;import net.minecraftforge.network.*;import net.minecraftforge.common.MinecraftForge;import net.minecraftforge.event.entity.player.PlayerEvent;" : neo ? "import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;import net.neoforged.neoforge.network.PacketDistributor;import net.neoforged.neoforge.common.NeoForge;import net.neoforged.neoforge.event.entity.player.PlayerEvent;" : "import net.fabricmc.fabric.api.networking.v1.EntityTrackingEvents;import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;import net.fabricmc.fabric.api.networking.v1.ServerPlayNetworking;"}
public final class PlayerMotionPackets {
  static java.util.function.Consumer<Frame> receiver=frame->{};
  static final Set<String> IDS=Set.of(${ids});
  static final Map<ServerPlayer,Frame> playing=new WeakHashMap<>();
  private static float duration(String name){return switch(name){${durationCases}default->0f;};}
  public record Frame(UUID player,String name,long since) implements CustomPacketPayload {
    public static final Type<Frame> TYPE=new Type<>(ResourceLocation.fromNamespaceAndPath("${c.id}","player_motion"));
    public static final StreamCodec<RegistryFriendlyByteBuf,Frame> CODEC=StreamCodec.of((buf,f)->{buf.writeUUID(f.player());buf.writeUtf(f.name(),64);buf.writeLong(f.since());},buf->new Frame(buf.readUUID(),buf.readUtf(64),buf.readLong()));
    public Type<Frame> type(){return TYPE;}
  }
  ${
    forge
      ? `private static final SimpleChannel CHANNEL=ChannelBuilder.named(Frame.TYPE.id()).networkProtocolVersion(1).simpleChannel();
  public static void register(IEventBus bus){CHANNEL.messageBuilder(Frame.class,NetworkDirection.PLAY_TO_CLIENT).codec(Frame.CODEC).consumerMainThread((packet,context)->receiver.accept(packet)).add();CHANNEL.build();MinecraftForge.EVENT_BUS.addListener((PlayerEvent.StartTracking e)->{if(e.getEntity() instanceof ServerPlayer viewer&&e.getTarget() instanceof ServerPlayer player)tracking(player,viewer);});MinecraftForge.EVENT_BUS.addListener((net.minecraftforge.event.RegisterCommandsEvent e)->e.getDispatcher().register(net.minecraft.commands.Commands.literal("rimeweave_${c.id}_animation").requires(source->source.hasPermission(2)).then(net.minecraft.commands.Commands.argument("name",com.mojang.brigadier.arguments.StringArgumentType.word()).executes(ctx->{String name=com.mojang.brigadier.arguments.StringArgumentType.getString(ctx,"name");send(ctx.getSource().getPlayerOrException(),name.equals("stop")?"":name);return 1;}))));}`
      : neo
      ? `public static void register(IEventBus bus){bus.addListener(PlayerMotionPackets::payloads);NeoForge.EVENT_BUS.addListener((PlayerEvent.StartTracking e)->{if(e.getEntity() instanceof ServerPlayer viewer&&e.getTarget() instanceof ServerPlayer player)tracking(player,viewer);});}
  private static void payloads(RegisterPayloadHandlersEvent event){event.registrar("1").playToClient(Frame.TYPE,Frame.CODEC,(packet,context)->context.enqueueWork(()->receiver.accept(packet)));}`
      : `public static void register(){PayloadTypeRegistry.playS2C().register(Frame.TYPE,Frame.CODEC);EntityTrackingEvents.START_TRACKING.register((entity,viewer)->{if(entity instanceof ServerPlayer player)tracking(player,viewer);});}`
  }
  public static void send(ServerPlayer player,String name){
    if(!name.isEmpty()&&!IDS.contains(name))throw new IllegalArgumentException("Unknown player animation: "+name);
    Frame frame=new Frame(player.getUUID(),name,player.level().getGameTime());
    if(name.isEmpty())playing.remove(player);else playing.put(player,frame);
    for(ServerPlayer viewer:player.serverLevel().players())sendFrame(viewer,frame);
  }
  private static void sendFrame(ServerPlayer viewer,Frame frame){${forge ? "CHANNEL.send(frame,viewer.connection.getConnection());" : neo ? "PacketDistributor.sendToPlayer(viewer,frame);" : "if(ServerPlayNetworking.canSend(viewer,Frame.TYPE))ServerPlayNetworking.send(viewer,frame);"}}
  private static void tracking(ServerPlayer player,ServerPlayer viewer){Frame frame=playing.get(player);if(frame==null)return;if(player.level().getGameTime()-frame.since()>duration(frame.name())){playing.remove(player);return;}sendFrame(viewer,frame);}

}`;
  const client = `package ${pkg};
import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.model.PlayerModel;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.world.entity.LivingEntity;
${forge ? "import net.minecraftforge.common.MinecraftForge;import net.minecraftforge.client.event.ClientPlayerNetworkEvent;" : neo ? "import net.neoforged.neoforge.common.NeoForge;import net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent;" : "import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;"}
public final class PlayerMotionClient {
  private static final Map<UUID,PlayerMotionPackets.Frame> active=new HashMap<>();
  private static final WeakHashMap<PlayerModel<?>,Pose<LivingEntity>> poses=new WeakHashMap<>();
  private static final WeakHashMap<ModelPart,Float> handOffsets=new WeakHashMap<>();
  private static final Pose<LivingEntity> itemPose=new Pose<>();
  public static void register(){
    PlayerMotionPackets.receiver=PlayerMotionClient::receive;
    ${
      forge ? `MinecraftForge.EVENT_BUS.addListener((ClientPlayerNetworkEvent.LoggingOut e)->clear());` : neo
        ? `NeoForge.EVENT_BUS.addListener((ClientPlayerNetworkEvent.LoggingOut e)->clear());`
        : `ClientPlayNetworking.registerGlobalReceiver(PlayerMotionPackets.Frame.TYPE,(packet,context)->context.client().execute(()->receive(packet)));
    ClientPlayConnectionEvents.DISCONNECT.register((handler,client)->clear());`
    }
  }
  private static void clear(){active.clear();poses.clear();handOffsets.clear();}
  private static void receive(PlayerMotionPackets.Frame frame){if(frame.name().isEmpty())active.remove(frame.player());else active.put(frame.player(),frame);}
  private static float duration(String name){return switch(name){${durationCases}default->0f;};}
  private static PlayerMotionPackets.Frame current(LivingEntity player){
    var frame=active.get(player.getUUID());if(frame==null)return null;
    if(player.level().getGameTime()-frame.since()>duration(frame.name())){active.remove(player.getUUID());return null;}
    return frame;
  }
  public static float armPitch(ModelPart part){return handOffsets.getOrDefault(part,0f);}
  public static void restore(PlayerModel<?> model){Pose<LivingEntity> pose=poses.get(model);if(pose!=null)pose.restore();handOffsets.remove(model.rightArm);handOffsets.remove(model.leftArm);handOffsets.remove(model.rightSleeve);handOffsets.remove(model.leftSleeve);}
  public static void apply(PlayerModel<?> model,LivingEntity player,float intensity,float age){
    var frame=current(player);if(frame==null)return;
    Pose<LivingEntity> pose=poses.computeIfAbsent(model,Pose::new);
    pose.capture();
    var mc=Minecraft.getInstance();
    boolean first=player==mc.player && mc.options.getCameraType().isFirstPerson();
    float partial=first?mc.getTimer().getGameTimeDeltaPartialTick(false):Math.max(0,Math.min(1,age-player.tickCount));
    float elapsed=Math.max(0,player.level().getGameTime()-frame.since()+partial)/20f;
    pose.direct(frame.name(),player,elapsed,Math.max(0,Math.min(1,intensity)),(player.tickCount+partial)/20f);
    if(!first)pose.applyParents();
    model.hat.copyFrom(model.head);model.jacket.copyFrom(model.body);model.leftSleeve.copyFrom(model.leftArm);model.rightSleeve.copyFrom(model.rightArm);model.leftPants.copyFrom(model.leftLeg);model.rightPants.copyFrom(model.rightLeg);
    float right=model.rightArm.xRot-pose.saved[2][3],left=model.leftArm.xRot-pose.saved[3][3];handOffsets.put(model.rightArm,right);handOffsets.put(model.rightSleeve,right);handOffsets.put(model.leftArm,left);handOffsets.put(model.leftSleeve,left);
  }
  public static void transformItem(LivingEntity player,boolean right,boolean first,com.mojang.blaze3d.vertex.PoseStack stack){
    var frame=current(player);if(frame==null)return;
    for(ModelPart part:itemPose.parts)part.resetPose();
    float partial=Minecraft.getInstance().getTimer().getGameTimeDeltaPartialTick(false);
    float elapsed=Math.max(0,player.level().getGameTime()-frame.since()+partial)/20f;
    itemPose.direct(frame.name(),player,elapsed,Math.max(0,Math.min(1,player.walkAnimation.speed())),(player.tickCount+partial)/20f);
    // Third-person items already inherit the animated arm from translateToHand.
    if(first)(right?itemPose.${part("rightArm")}:itemPose.${part("leftArm")}).translateAndRotate(stack);
    if(right)itemPose.${part("rightItem")}.translateAndRotate(stack);
  }
  private static final class Pose<T extends LivingEntity> {
    ${playerBones.map((_, i) => `final ModelPart part${i};`).join("")}
    final ModelPart[] parts;
    final float[][] saved;
    boolean captured;
    Pose(){
      ${playerBones.map((_, i) => `part${i}=new ModelPart(java.util.List.of(),java.util.Map.of());`).join("")}
      parts=new ModelPart[]{${playerBones.map((_, i) => "part" + i).join(",")}};
      saved=new float[parts.length][9];
    }
    Pose(PlayerModel<?> model){
      ${playerBones.map((name, i) => i < playerModelBones.length
        ? `part${i}=model.${name};`
        : `part${i}=new ModelPart(java.util.List.of(),java.util.Map.of());`).join("")}
      parts=new ModelPart[]{${playerBones.map((_, i) => "part" + i).join(",")},model.hat,model.jacket,model.leftSleeve,model.rightSleeve,model.leftPants,model.rightPants};
      saved=new float[parts.length][9];
    }
    private final org.joml.Quaternionf parent=new org.joml.Quaternionf(),local=new org.joml.Quaternionf();
    private final org.joml.Vector3f offset=new org.joml.Vector3f();
    // PlayerModel parts are siblings. Move the joint centers as well as the axes,
    // composing only the animated deltas so the native pose is not applied twice.
    void applyParents(){
      inherit(${names.get("body")},0,${names.get("rightLeg")});
      inherit(${names.get("waist")},12,${names.get("rightLeg")});
      inherit(${names.get("root")},24,${playerModelBones.length});
    }
    private void inherit(int joint,float pivotY,int count){
      ModelPart p=parts[joint];float[] base=saved[joint];
      float x=p.x-base[0],y=p.y-base[1],z=p.z-base[2];
      float rx=p.xRot-base[3],ry=p.yRot-base[4],rz=p.zRot-base[5];
      if(x==0 && y==0 && z==0 && rx==0 && ry==0 && rz==0)return;
      parent.rotationZYX(rz,ry,rx);
      for(int i=0;i<count;i++){
        if(i==joint)continue;
        ModelPart child=parts[i];
        offset.set(child.x,child.y-pivotY,child.z).rotate(parent);
        child.setPos(offset.x+x,offset.y+pivotY+y,offset.z+z);
        local.rotationZYX(child.zRot,child.yRot,child.xRot).premul(parent).getEulerAnglesZYX(offset);
        child.setRotation(offset.x,offset.y,offset.z);
      }
    }
    void capture(){for(int i=0;i<parts.length;i++){var p=parts[i];var v=saved[i];v[0]=p.x;v[1]=p.y;v[2]=p.z;v[3]=p.xRot;v[4]=p.yRot;v[5]=p.zRot;v[6]=p.xScale;v[7]=p.yScale;v[8]=p.zScale;}captured=true;}
    void restore(){if(!captured)return;for(int i=0;i<parts.length;i++){var p=parts[i];var v=saved[i];p.x=v[0];p.y=v[1];p.z=v[2];p.xRot=v[3];p.yRot=v[4];p.zRot=v[5];p.xScale=v[6];p.yScale=v[7];p.zScale=v[8];}captured=false;}
    private final java.util.function.Function<T,String> behavior=e->null;
    private static float finiteVisual(double n){return Double.isFinite(n)?(float)n:0f;}
    ${compiled.source}
  }
}`;
  const modelMixin = `package ${pkg}.mixin;
import ${pkg}.PlayerMotionClient;
import net.minecraft.client.model.PlayerModel;
import net.minecraft.world.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
@Mixin(value=PlayerModel.class,remap=${!neo&&!forge}) public abstract class PlayerMotionModelMixin {
  @Inject(method="setupAnim(Lnet/minecraft/world/entity/LivingEntity;FFFFF)V",at=@At("HEAD")) private void rwRestore(LivingEntity entity,float swing,float amount,float age,float yaw,float pitch,CallbackInfo ci){PlayerMotionClient.restore((PlayerModel<?>)(Object)this);}
  @Inject(method="setupAnim(Lnet/minecraft/world/entity/LivingEntity;FFFFF)V",at=@At("TAIL")) private void rwApply(LivingEntity entity,float swing,float amount,float age,float yaw,float pitch,CallbackInfo ci){PlayerMotionClient.apply((PlayerModel<?>)(Object)this,entity,amount,age);}
}`;
  const handMixin = `package ${pkg}.mixin;
import ${pkg}.PlayerMotionClient;
import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.client.renderer.entity.player.PlayerRenderer;
import org.objectweb.asm.Opcodes;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
@Mixin(value=PlayerRenderer.class,remap=${!neo&&!forge}) public abstract class PlayerMotionHandMixin {
  // Vanilla resets the arm and sleeve separately. Add each pack's pitch after the reset.
  @Inject(method="renderHand",at=@At(value="FIELD",target="Lnet/minecraft/client/model/geom/ModelPart;xRot:F",opcode=Opcodes.PUTFIELD,ordinal=0,shift=At.Shift.AFTER))
  private void rwArmRotation(PoseStack stack,MultiBufferSource buffers,int light,AbstractClientPlayer player,ModelPart arm,ModelPart sleeve,CallbackInfo ci){arm.xRot+=PlayerMotionClient.armPitch(arm);}
  @Inject(method="renderHand",at=@At(value="FIELD",target="Lnet/minecraft/client/model/geom/ModelPart;xRot:F",opcode=Opcodes.PUTFIELD,ordinal=1,shift=At.Shift.AFTER))
  private void rwSleeveRotation(PoseStack stack,MultiBufferSource buffers,int light,AbstractClientPlayer player,ModelPart arm,ModelPart sleeve,CallbackInfo ci){sleeve.xRot+=PlayerMotionClient.armPitch(sleeve);}
}`;
  const itemMixin = `package ${pkg}.mixin;
import ${pkg}.PlayerMotionClient;
import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.renderer.ItemInHandRenderer;
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.ItemDisplayContext;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
@Mixin(value=ItemInHandRenderer.class,remap=${!neo&&!forge}) public abstract class PlayerMotionItemMixin {
  @Unique private static boolean rwFirstPerson(ItemDisplayContext context){return context==ItemDisplayContext.FIRST_PERSON_LEFT_HAND||context==ItemDisplayContext.FIRST_PERSON_RIGHT_HAND;}
  @Unique private static boolean rwHeld(LivingEntity entity,ItemDisplayContext context){return entity instanceof net.minecraft.world.entity.player.Player && (rwFirstPerson(context)||context==ItemDisplayContext.THIRD_PERSON_RIGHT_HAND);}
  @Inject(method="renderItem",at=@At("HEAD")) private void rwItemPose(LivingEntity entity,ItemStack item,ItemDisplayContext context,boolean left,PoseStack stack,MultiBufferSource buffers,int light,CallbackInfo ci){
    if(rwHeld(entity,context)){stack.pushPose();PlayerMotionClient.transformItem(entity,context!=ItemDisplayContext.FIRST_PERSON_LEFT_HAND,rwFirstPerson(context),stack);}
  }
  @Inject(method="renderItem",at=@At("RETURN")) private void rwItemRestore(LivingEntity entity,ItemStack item,ItemDisplayContext context,boolean left,PoseStack stack,MultiBufferSource buffers,int light,CallbackInfo ci){if(rwHeld(entity,context))stack.popPose();}
}`;
  const mixinName = c.id + ".player-motion.mixins.json";
  const mixin = JSON.stringify({
    required: true,
    minVersion: "0.8",
    package: pkg + ".mixin",
    compatibilityLevel: "JAVA_21",
    client: ["PlayerMotionModelMixin", "PlayerMotionHandMixin", "PlayerMotionItemMixin"],
    injectors: { defaultRequire: 1 },
  });
  return { packet, client, modelMixin, handMixin, itemMixin, mixin, mixinName };
}
