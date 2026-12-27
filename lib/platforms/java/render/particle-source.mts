import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ParticleAsset } from "../../../compiler/particles/assets.mts";
import type { Files } from "../../../build/artifacts.mts";
import { frameworkRoot } from "../../../project/paths.mts";

export function javaParticleResources(assets: ParticleAsset[], files: Files) {
  for (const asset of assets) {
    const { namespace, path } = asset;
    const texture = `rimeweave/${path}`;
    const generated = {
      [`assets/${namespace}/particles/${path}.json`]: JSON.stringify({
        textures: [`${namespace}:${texture}`],
      }),
      [`assets/${namespace}/textures/particle/${texture}.png`]: asset.texture,
    };
    for (const [key, value] of Object.entries(generated)) {
      if (Object.hasOwn(files, key)) throw Error("Duplicate particle resource: " + key);
      files[key] = value;
    }
  }
}

export function javaParticleSources(
  id: string,
  assets: ParticleAsset[],
  target: "fabric" | "neoforge",
) {
  const pkg = `rimeweave.mod_${id}`;
  const fabric = target === "fabric";
  const namespaces = [...new Set(assets.map((a) => a.namespace))];
  const registration = assets.map((asset, i) =>
    fabric
      ? `private static final ParticleEffectType REG_${i}=Registry.register(BuiltInRegistries.PARTICLE_TYPE,ResourceLocation.parse(${JSON.stringify(asset.id)}),new ParticleEffectType());\n public static final java.util.function.Supplier<ParticleEffectType> TYPE_${i}=()->REG_${i};`
      : `public static final java.util.function.Supplier<ParticleEffectType> TYPE_${i}=REG_${namespaces.indexOf(asset.namespace)}.register(${JSON.stringify(asset.path)},ParticleEffectType::new);`,
  );
  // Fabric registers each type in its static initializer. NeoForge defers registration to the mod bus.
  const common = `package ${pkg};
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.particles.*;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.Level;
import net.minecraft.server.level.ServerLevel;
${fabric ? "" : "import net.neoforged.bus.api.IEventBus; import net.neoforged.neoforge.registries.DeferredRegister;"}
public final class ParticleEffects {
 ${fabric ? "" : namespaces.map((namespace, i) => `private static final DeferredRegister<ParticleType<?>> REG_${i}=DeferredRegister.create(BuiltInRegistries.PARTICLE_TYPE,${JSON.stringify(namespace)});`).join("\n")}
 ${registration.join("\n")}
 public static void register(${fabric ? "" : "IEventBus bus"}) {${fabric ? "" : namespaces.map((_, i) => `REG_${i}.register(bus);`).join("")}}
 public static void spawn(Object server, String effect, String dimension, double x, double y, double z,String variables) {
  ParticleEffectType type=switch(effect) {${assets.map((asset, i) => `case ${JSON.stringify(asset.id)} -> TYPE_${i}.get();`).join("\n")} default -> throw new IllegalArgumentException("Unknown particle: "+effect);};
  var key=switch(dimension){case "overworld" -> Level.OVERWORLD;case "nether" -> Level.NETHER;case "end" -> Level.END;default -> net.minecraft.resources.ResourceKey.<Level>create(net.minecraft.core.registries.Registries.DIMENSION,net.minecraft.resources.ResourceLocation.parse(dimension));};
  if(!Double.isFinite(x)||!Double.isFinite(y)||!Double.isFinite(z))throw new IllegalArgumentException("Invalid particle position");
  ServerLevel level=((MinecraftServer)server).getLevel(key);
  if(level==null)throw new IllegalStateException("Dimension not loaded: "+dimension);
  level.sendParticles(type.options(variables),x,y,z,1,0,0,0,0);
 }
}`;
  const client = `package ${pkg};
import static ${pkg}.ParticleClient.*;
${fabric ? "import net.fabricmc.fabric.api.client.particle.v1.ParticleFactoryRegistry;" : "import net.neoforged.bus.api.IEventBus; import net.neoforged.neoforge.client.event.RegisterParticleProvidersEvent;"}
public final class ClientParticles {
 ${fabric ? "public static void register() {" : "public static void register(IEventBus bus){bus.addListener(ClientParticles::providers);} private static void providers(RegisterParticleProvidersEvent event) {"}
 ${assets.map((asset, i) => `${fabric ? "ParticleFactoryRegistry.getInstance().register" : "event.registerSpriteSet"}(ParticleEffects.TYPE_${i}.get(),sprites -> ParticleClient.provider(ParticleEffects.TYPE_${i}.get(),${asset.plan},sprites));`).join("\n")}
 }
}`;
  const runtime = readFileSync(
    join(frameworkRoot, "runtime", "java", "particles", "ParticleClient.java"),
    "utf8",
  ).replace("package dev.rimeweave.particles;", `package ${pkg};`);
  const typeSource = readFileSync(
    join(frameworkRoot, "runtime", "java", "particles", "ParticleEffectType.java"),
    "utf8",
  ).replace("package dev.rimeweave.particles;", `package ${pkg};`);
  return { common, client, runtime, typeSource };
}
