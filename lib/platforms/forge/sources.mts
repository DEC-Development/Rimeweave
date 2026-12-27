/** Shared Java content uses the deferred-registration family. Forge's registry,
 * constructor and event signatures differ from NeoForge at the loader boundary. */
export function forgeSource(name: string, source: string): string {
  let value = source
    .replaceAll("net.neoforged.bus.api", "net.minecraftforge.eventbus.api")
    .replaceAll("net.neoforged.neoforge.", "net.minecraftforge.")
    .replaceAll("net.minecraftforge.common.NeoForge", "net.minecraftforge.common.MinecraftForge")
    .replaceAll(
      "net.minecraftforge.event.tick.ServerTickEvent",
      "net.minecraftforge.event.TickEvent.ServerTickEvent",
    )
    .replaceAll("net.neoforged.fml.", "net.minecraftforge.fml.")
    .replaceAll("net.neoforged.api.distmarker", "net.minecraftforge.api.distmarker")
    .replaceAll(
      "import net.minecraftforge.registries.DeferredHolder;",
      "import net.minecraftforge.registries.RegistryObject;",
    )
    .replaceAll("DeferredHolder<ArmorMaterial,ArmorMaterial>", "RegistryObject<ArmorMaterial>")
    .replace(/super\((ARMOR_\d+),/g, "super($1.getHolder().orElseThrow(),")
    .replace(
      /DeferredRegister\.create\(BuiltInRegistries\.(\w+),/g,
      "DeferredRegister.create(net.minecraft.core.registries.Registries.$1,",
    );
  if (name === "Entry.java") {
    value = value
      .replace(
        "public Entry(IEventBus bus){",
        "public Entry(net.minecraftforge.fml.javafmlmod.FMLJavaModLoadingContext context){IEventBus bus=context.getModEventBus();",
      )
      .replaceAll('"neoforge",', '"forge",');
  }
  if (name === "GameEvents.java") {
    value = value
      .replaceAll("NeoForge.EVENT_BUS", "MinecraftForge.EVENT_BUS")
      .replace("LivingIncomingDamageEvent.class,event->", "(LivingHurtEvent event)->")
      .replace("LivingDamageEvent.Post.class,event->", "(LivingDamageEvent event)->")
      .replace("event.getNewDamage()", "event.getAmount()")
      .replace(
        /(LivingDeathEvent|EntityJoinLevelEvent|EntityLeaveLevelEvent)\.class,event->/g,
        "($1 event)->",
      );
  }
  if (name === "ContainerClient.java") {
    value = value
      .replace(
        "import net.minecraftforge.client.event.RegisterMenuScreensEvent;",
        "import net.minecraftforge.fml.event.lifecycle.FMLClientSetupEvent;",
      )
      .replace(
        "private static void screens(RegisterMenuScreensEvent event){",
        "private static void screens(FMLClientSetupEvent event){event.enqueueWork(()->{",
      )
      .replace(
        /event\.register\((ContainerMenus\.TYPE_\d+\.get\(\)),Screen::new\);/g,
        "MenuScreens.register($1,Screen::new);",
      )
      .replace(
        "Screen::new);}\n  static final class Screen",
        "Screen::new);});}\n  static final class Screen",
      );
  }
  return value;
}
