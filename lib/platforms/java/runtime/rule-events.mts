import type { ContentDefinitions } from "../../../compiler/content.mts";

export function ruleEvents(
  id: string,
  target: "fabric" | "neoforge" | "forge",
  uses: NonNullable<ContentDefinitions["itemUses"]>,
  screens: boolean,
) {
  const fabric = target === "fabric";
  const api = target === "neoforge" ? "net.neoforged.neoforge" : "net.minecraftforge";
  const bus =
    api + (target === "neoforge" ? ".common.NeoForge" : ".common.MinecraftForge") + ".EVENT_BUS";
  const hooks: string[] = [];
  const methods: string[] = [];
  if (screens) {
    hooks.push(
      fabric
        ? "net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback.EVENT.register((dispatcher,registry,environment)->registerScreens(dispatcher));"
        : `${bus}.addListener((${api}.event.RegisterCommandsEvent event)->registerScreens(event.getDispatcher()));`,
    );
    methods.push(`
  private static void registerScreens(com.mojang.brigadier.CommandDispatcher<net.minecraft.commands.CommandSourceStack> dispatcher){
    dispatcher.register(net.minecraft.commands.Commands.literal("rimeweave_${id}_screen")
      .requires(source->source.hasPermission(2))
      .then(net.minecraft.commands.Commands.argument("screen",com.mojang.brigadier.arguments.StringArgumentType.word()).executes(ctx->{
        var data=new com.google.gson.JsonObject();
        data.addProperty("screen",com.mojang.brigadier.arguments.StringArgumentType.getString(ctx,"screen"));
        send(ctx.getSource().getPlayerOrException(),data.toString());
        return 1;
      })));
  }`);
  }
  if (uses.length) {
    hooks.push(
      fabric
        ? `net.fabricmc.fabric.api.event.player.UseBlockCallback.EVENT.register((player,world,hand,hit)->{
      if(player instanceof ServerPlayer serverPlayer && hand==net.minecraft.world.InteractionHand.MAIN_HAND)useItem(serverPlayer);
      return net.minecraft.world.InteractionResult.PASS;
    });`
        : `${bus}.addListener((${api}.event.entity.player.PlayerInteractEvent.RightClickBlock event)->{
      if(event.getEntity() instanceof ServerPlayer serverPlayer && event.getHand()==net.minecraft.world.InteractionHand.MAIN_HAND)useItem(serverPlayer);
    });`,
    );
    methods.push(`
  private static void useItem(ServerPlayer player){
    if(player.isSpectator())return;
    String item=net.minecraft.core.registries.BuiltInRegistries.ITEM.getKey(player.getMainHandItem().getItem()).toString();
    String fn=switch(item){
      ${uses.map(({ item, fn }) => `case "${item}" -> "${id}:${fn}";`).join("\n      ")}
      default -> null;
    };
    if(fn!=null)player.server.getCommands().performPrefixedCommand(
      player.createCommandSourceStack().withSuppressedOutput().withPermission(2),"function "+fn);
  }`);
  }
  return { hooks: hooks.join("\n    "), methods: methods.join("\n") };
}
