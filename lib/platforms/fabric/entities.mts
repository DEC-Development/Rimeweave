import { javaFogSources } from "../java/render/fog-source.mts";
import type { Fog } from "../../../sdk/worldgen.mts";
import { worldViewSources } from "./world-view.mts";
import { javaPlayerMotionSources } from "../java/entities/player-motion.mts";
import { java1211 } from "../java/versions/1.21.1.mts";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { unzipSync } from "fflate";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import { frameworkRoot } from "../../project/paths.mts";
import { javaParticleSources, javaParticleResources } from "../java/render/particle-source.mts";
import { javaHudSources } from "../java/ui/hud-source.mts";
import { javaContainerSources } from "../java/ui/container-source.mts";
import { javaUiMotion } from "../java/ui/ui-motion.mts";
import { javaProjectileSources } from "../java/content/projectile-source.mts";
import { javaArmorClient } from "../java/content/armor-source.mts";
import {javaEntityModel} from "../java/entities/entity-model.mts";
import { javaGameSource,javaGameEventsSource } from "../java/runtime/game-source.mts";
import { emptyContent, hasContent, javaContentSources, javaContentResources } from "../java/content/content-source.mts";
import { javaBlockDataSource } from "../java/content/stations.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import type { ParticleAsset } from "../../compiler/particles/assets.mts";
import {
  javaEntitySource,
  javaEntityImports,
  javaEntityEventsSource,
  javaEntityTexture,
  spawnCategory,
} from "../java/entities/entity-source.mts";

/** Compile mapped Minecraft classes with Loom, then package intermediary bytecode. */
export function fabricEntities(c: Config, entities: EntityPlan[], particles: ParticleAsset[] = [], content: ContentDefinitions = emptyContent, hud=false, worldgen?: string, fogs: readonly Fog[] = []): Files {
  if (c.mode!=="runtime" && !entities.length && !particles.length && !hasContent(content) && !hud && !worldgen) return {};
  const fog = javaFogSources(c.id,fogs,"fabric");
  const gameSource=c.mode==="runtime"?javaGameSource(c.id,!!content.playerAnimations?.length,content.rendering,!!content.rendering,!!fog,content.choices):undefined;
  const gameEvents=c.mode==="runtime"?javaGameEventsSource(c.id,"fabric"):undefined;
  const models=entities.map((entity,index)=>javaEntityModel(c,entity,index,particles));
  for (const entity of entities) {
    if (
      entity.appearance?.texture !== undefined &&
      (typeof entity.appearance.texture !== "string" ||
        !/^[a-z0-9_.-]+:textures\/[a-z0-9_./-]+[.]png$/.test(entity.appearance.texture) ||
        entity.appearance.texture.split("/").includes(".."))
    )
      throw Error("Invalid Java texture resource location for " + entity.id);
  }
  const pkg = "rimeweave.generated_" + c.id;
  const blockLayers = content.blocks.flatMap(block => {
    const modes = [block.opacity, ...[block.materials, ...(block.variants ?? []).map(v => v.materials)]
      .flatMap(map => map && map !== "variants" ? Object.values(map).map(m => typeof m === "string" ? undefined : m.opacity) : [])];
    const layer = modes.includes("translucent") ? "translucent" : modes.includes("cutout") || block.plant ? "cutout" : undefined;
    return layer ? [`net.fabricmc.fabric.api.blockrenderlayer.v1.BlockRenderLayerMap.INSTANCE.putBlock(net.minecraft.core.registries.BuiltInRegistries.BLOCK.get(ResourceLocation.parse("${c.id}:${block.id}")),net.minecraft.client.renderer.RenderType.${layer}());`] : [];
  }).join("\n");
  const rules=javaItemRules(c.id,content,true,!!gameEvents);
  const views = content.rendering ? worldViewSources(c.id) : undefined;
  const playerMotion=javaPlayerMotionSources(c,content.playerAnimations??[],"fabric");
  // On 1.21.1, shutdown passes an unlimited budget. An unload can requeue itself
  // until generation releases its reference on the server thread between passes.
  const shutdown = content.dimensions?.length ? {
    name: c.id + ".chunk-unload.mixins.json",
    config: { required: true, minVersion: "0.8", package: `rimeweave.mod_${c.id}.mixin.world`,
      compatibilityLevel: "JAVA_21", mixins: ["ChunkUnloadMixin"], injectors: { defaultRequire: 1 } },
    source: `package rimeweave.mod_${c.id}.mixin.world;
import java.util.function.BooleanSupplier;
import net.minecraft.server.MinecraftServer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyArg;

@Mixin(MinecraftServer.class)
public abstract class ChunkUnloadMixin {
  @ModifyArg(method="stopServer",at=@At(value="INVOKE",target="Lnet/minecraft/server/level/ServerChunkCache;tick(Ljava/util/function/BooleanSupplier;Z)V"),index=0)
  private BooleanSupplier ${c.id}$unloadBudget(BooleanSupplier original) {
    // One batch per level. ChunkMap also drains entries above its 2000-task threshold.
    int[] left = {2000};
    return () -> left[0]-- > 0 && original.getAsBoolean();
  }
}`,
  } : undefined;
  const mixins = [playerMotion?.mixinName, rules?.name, views?.name, fog?.fabric?.name, shutdown?.name].filter(Boolean);
  const hudSources=hud||content.rendering||content.choices?javaHudSources(c,"fabric",content.rendering,content.screens,content.itemUses,content.choices):undefined;
  const containerSources=javaContainerSources(c,content,false);
  const uiMotion=hudSources||containerSources?javaUiMotion(c):undefined;
  const projectileClient=javaProjectileSources(c,content,false).client;
  const armorClient=javaArmorClient(c,content,"fabric");
  const contentSources = hasContent(content) ? javaContentSources(c,content,"fabric") : undefined;
  const particleSources = particles.length ? javaParticleSources(c.id, particles, "fabric") : undefined;
  const packagePath = pkg.replaceAll(".", "/");
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        id: c.id,
        toolchain: java1211,
        entityBuilder: "fabric-no-dfu-id",
        entities,
        ...(entities.length ? {textures:entities.map(entity=>javaEntityTexture(c,entity))} : {}),
        sources: entities.map((entity, index) => javaEntitySource(entity, "Entity" + index, c.id)),
        events: javaEntityEventsSource(c.id),
        imports: javaEntityImports,
        gameSource,
        fog,
        worldgen,
        shutdown,
        views,
        blockData:javaBlockDataSource(c.id),
        gameEvents,
        models,
        playerMotion,rules,blockLayers,
        ...(particleSources ? { particleSources } : {}),
        ...(contentSources ? { contentSources } : {}),
        ...(armorClient ? {armorClient}:{}),
        ...(projectileClient?{projectileClient}:{}),
        ...(hudSources ? {hudSources}:{}),
        ...(containerSources?{containerSources}:{}),
        ...(uiMotion?{uiMotion}:{}),
      }),
    )
    .digest("hex")
    .slice(0, 20);
  const root = frameworkRoot;
  const dir = join(c.root, ".rimeweave", "fabric-entities", digest);
  const artifact = join(dir, "build", "libs", "entity-1.0.0.jar");
  const main = join(dir, "src", "main", "java", ...pkg.split("."));
  const client = join(dir, "src", "client", "java", ...pkg.split("."));
  if (!existsSync(artifact)) {
    mkdirSync(main, { recursive: true });
    mkdirSync(client, { recursive: true });
    mkdirSync(join(dir, "src", "main", "resources"), { recursive: true });
    mkdirSync(join(dir, "gradle", "wrapper"), { recursive: true });
    for (const name of ["gradle-wrapper.jar", "gradle-wrapper.properties"])
      copyFileSync(
        join(root, "runtime", "java", "gradle", "wrapper", name),
        join(dir, "gradle", "wrapper", name),
      );
    writeFileSync(
      join(dir, "settings.gradle"),
      `pluginManagement { repositories { maven { url = 'https://maven.fabricmc.net/' }; mavenCentral(); gradlePluginPortal() } }\nrootProject.name = 'entity'\n`,
    );
    writeFileSync(
      join(dir, "gradle.properties"),
      "org.gradle.jvmargs=-Xmx1G\norg.gradle.parallel=false\n",
    );
    writeFileSync(
      join(dir, "build.gradle"),
      `plugins { id 'fabric-loom' version '${java1211.fabric.loom}' }\nversion='1.0.0'\nloom { splitEnvironmentSourceSets(); mods { '${c.id}' { sourceSet sourceSets.main; sourceSet sourceSets.client } } }\ndependencies { minecraft 'com.mojang:minecraft:${java1211.minecraft}'; mappings loom.officialMojangMappings(); modImplementation 'net.fabricmc:fabric-loader:${java1211.fabric.loader}'; modImplementation 'net.fabricmc.fabric-api:fabric-api:${java1211.fabric.api}' }\ntasks.withType(JavaCompile).configureEach { options.release=${java1211.java} }\n`,
    );
    writeFileSync(
      join(dir, "src", "main", "resources", "fabric.mod.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: c.id,
        version: "1.0.0",
        environment: "*",
        entrypoints: { main: [pkg + ".EntityInit"], client: [pkg + ".EntityClient"] },
        ...(mixins.length ? {mixins} : {}),
        depends: {
          fabricloader: ">=" + java1211.fabric.loader,
          minecraft: java1211.minecraft,
          "fabric-api": "*",
          java: ">=" + java1211.java,
        },
      }),
    );
    const registrations: string[] = [];
    const attributes: string[] = [];
    const renderers: string[] = [];
    const bridge = join(dir, "src", "main", "java", "rimeweave", "mod_" + c.id);
    mkdirSync(bridge, { recursive: true });
    if(rules){
      for(const [name,source] of Object.entries(rules.sources))writeFileSync(join(bridge,name+".java"),source);
      if (rules.useMovement) {
        const clientBridge = join(dir, "src", "client", "java", "rimeweave", "mod_" + c.id);
        mkdirSync(clientBridge, { recursive: true });
        writeFileSync(join(clientBridge, "ContentUseMovementMixin.java"), rules.useMovement);
      }
      writeFileSync(join(dir,"src","main","resources",rules.name),JSON.stringify(rules.config));
    }
    if (worldgen) writeFileSync(join(bridge, "ContentWorldgen.java"), worldgen);
    if (shutdown) {
      writeFileSync(join(bridge, "ChunkUnloadMixin.java"), shutdown.source);
      writeFileSync(join(dir, "src", "main", "resources", shutdown.name), JSON.stringify(shutdown.config));
    }
    if(gameSource)writeFileSync(join(bridge,"GameAccess.java"),gameSource);
    writeFileSync(join(bridge,"RWBlockData.java"),javaBlockDataSource(c.id));
    if(gameEvents)writeFileSync(join(bridge,"GameEvents.java"),gameEvents);
    if (fog?.fabric) {
      const clientBridge = join(dir,"src","client","java","rimeweave","mod_" + c.id);
      mkdirSync(clientBridge,{recursive:true});
      writeFileSync(join(bridge,"FogPackets.java"),fog.packets);
      writeFileSync(join(clientBridge,"FogClient.java"),fog.client);
      writeFileSync(join(clientBridge,"FogRendererMixin.java"),fog.fabric.mixin);
      writeFileSync(join(dir,"src","main","resources",fog.fabric.name),JSON.stringify(fog.fabric.config));
    }
    if(playerMotion){
      const clientBridge=join(dir,"src","client","java","rimeweave","mod_"+c.id);mkdirSync(clientBridge,{recursive:true});
      writeFileSync(join(bridge,"PlayerMotionPackets.java"),playerMotion.packet);
      writeFileSync(join(clientBridge,"PlayerMotionClient.java"),playerMotion.client);
      writeFileSync(join(clientBridge,"PlayerMotionModelMixin.java"),playerMotion.modelMixin);
      writeFileSync(join(clientBridge,"PlayerMotionHandMixin.java"),playerMotion.handMixin);
      writeFileSync(join(clientBridge,"PlayerMotionItemMixin.java"),playerMotion.itemMixin);
      writeFileSync(join(dir,"src","main","resources",playerMotion.mixinName),playerMotion.mixin);
    }
    if (views) {
      const clientBridge=join(dir,"src","client","java","rimeweave","mod_"+c.id);
      mkdirSync(clientBridge,{recursive:true});
      writeFileSync(join(clientBridge,"HudWorldViews.java"),views.client);
      writeFileSync(join(clientBridge,"WorldViewMixin.java"),views.mixin);
      writeFileSync(join(clientBridge,"ViewSectionsMixin.java"),views.sections);
      writeFileSync(join(clientBridge,"ViewCameraMixin.java"),views.camera);
      writeFileSync(join(clientBridge,"ViewMotionMixin.java"),views.motion);
      writeFileSync(join(dir,"src","main","resources",views.name),JSON.stringify(views.config));
    }
    if(hudSources){const clientBridge=join(dir,"src","client","java","rimeweave","mod_"+c.id);mkdirSync(clientBridge,{recursive:true});writeFileSync(join(bridge,"HudPackets.java"),hudSources.common);writeFileSync(join(clientBridge,"HudClient.java"),hudSources.client);}
    if(containerSources||uiMotion){const clientBridge=join(dir,"src","client","java","rimeweave","mod_"+c.id);mkdirSync(clientBridge,{recursive:true});if(containerSources){writeFileSync(join(bridge,"ContainerMenus.java"),containerSources.common);writeFileSync(join(clientBridge,"ContainerClient.java"),containerSources.client);}if(uiMotion)writeFileSync(join(clientBridge,"UiMotion.java"),uiMotion);}
    if(projectileClient){const clientBridge=join(dir,"src","client","java","rimeweave","mod_"+c.id);mkdirSync(clientBridge,{recursive:true});writeFileSync(join(clientBridge,"ProjectileClient.java"),projectileClient);}
    if(armorClient){const clientBridge=join(dir,"src","client","java","rimeweave","mod_"+c.id);mkdirSync(clientBridge,{recursive:true});writeFileSync(join(clientBridge,"ContentArmorClient.java"),armorClient);}
    if(contentSources) for(const [name,source] of Object.entries(contentSources)) writeFileSync(join(bridge,name),source);
    if (entities.length) writeFileSync(join(bridge, "EntityEvents.java"), javaEntityEventsSource(c.id));
    if (particleSources) {
      const clientBridge = join(dir, "src", "client", "java", "rimeweave", "mod_" + c.id);
      mkdirSync(clientBridge, { recursive: true });
      writeFileSync(join(bridge, "ParticleEffects.java"), particleSources.common);
      writeFileSync(join(bridge, "ParticleEffectType.java"), particleSources.typeSource);
      writeFileSync(join(clientBridge, "ClientParticles.java"), particleSources.client);
      writeFileSync(join(clientBridge, "ParticleClient.java"), particleSources.runtime);
    }
    for (const [index, e] of entities.entries()) {
      const clazz = "Entity" + index,
        constant = "TYPE_" + index;
      writeFileSync(
        join(main, clazz + ".java"),
        `package ${pkg};\n${javaEntityImports}\n${javaEntitySource(e, clazz, c.id)}\n`,
      );
      registrations.push(
        `public static final EntityType<${clazz}> ${constant} = Registry.register(BuiltInRegistries.ENTITY_TYPE,ResourceLocation.fromNamespaceAndPath("${c.id}","${e.id}"),EntityType.Builder.of(${clazz}::new,MobCategory.${spawnCategory(e)}).sized(${e.size.width}f,${e.size.height}f).build());`,
      );
      attributes.push(
        `FabricDefaultAttributeRegistry.register(${constant},${clazz}.attributes());`,
      );
      for (const group of e.spawn?.groups ?? []) {
        attributes.push(`net.fabricmc.fabric.api.biome.v1.BiomeModifications.addSpawn(
          net.fabricmc.fabric.api.biome.v1.BiomeSelectors.tag(net.minecraft.tags.TagKey.create(
            net.minecraft.core.registries.Registries.BIOME,ResourceLocation.parse("${group.tag}"))),
          MobCategory.${spawnCategory(e)},${constant},${group.weight},${group.min},${group.max});`);
      }
      const texture = javaEntityTexture(c,e);
      const model=models[index];
      if(model)writeFileSync(join(client,model.clazz+".java"),`package ${pkg};\n${model.source}`);
      renderers.push(
        model?`EntityRendererRegistry.register(EntityInit.${constant},context->${model.clazz}.renderer(context,${clazz}::rimeweaveState,${clazz}::rimeweaveStateAge,${clazz}::rimeweaveAction,${clazz}::rimeweaveActionAge,ResourceLocation.parse("${texture}")));`:`EntityRendererRegistry.register(EntityInit.${constant}, context -> new MobRenderer<${clazz},PigModel<${clazz}>>(context,new PigModel<>(context.bakeLayer(ModelLayers.PIG)),.5f) { @Override public ResourceLocation getTextureLocation(${clazz} entity){return ResourceLocation.parse("${texture}");} });`,
      );
    }
    writeFileSync(
      join(main, "EntityInit.java"),
      `package ${pkg};\nimport net.fabricmc.api.ModInitializer;import net.fabricmc.fabric.api.object.builder.v1.entity.FabricDefaultAttributeRegistry;import net.minecraft.core.Registry;import net.minecraft.core.registries.BuiltInRegistries;import net.minecraft.resources.ResourceLocation;import net.minecraft.world.entity.*;\npublic class EntityInit implements ModInitializer { ${registrations.join("\n")} public void onInitialize(){${hudSources ? `rimeweave.mod_${c.id}.HudPackets.register();`:""}${fog?`rimeweave.mod_${c.id}.FogPackets.register();`:""}${playerMotion?`rimeweave.mod_${c.id}.PlayerMotionPackets.register();`:""}${containerSources?`rimeweave.mod_${c.id}.ContainerMenus.register();`:""}${contentSources ? `rimeweave.mod_${c.id}.ContentInit.register();` : ""}${worldgen ? `rimeweave.mod_${c.id}.ContentWorldgen.register();` : ""}${particles.length ? `rimeweave.mod_${c.id}.ParticleEffects.register();` : ""}${attributes.join("\n")}} }\n`,
    );
    writeFileSync(
      join(client, "EntityClient.java"),
      `package ${pkg};\nimport net.fabricmc.api.ClientModInitializer;import net.fabricmc.fabric.api.client.rendering.v1.EntityRendererRegistry;import net.minecraft.client.renderer.entity.MobRenderer;import net.minecraft.client.model.PigModel;import net.minecraft.client.model.geom.ModelLayers;import net.minecraft.resources.ResourceLocation;\npublic class EntityClient implements ClientModInitializer { public void onInitializeClient(){${blockLayers}${hudSources ? `rimeweave.mod_${c.id}.HudClient.register();`:""}${fog?`rimeweave.mod_${c.id}.FogClient.register();`:""}${playerMotion?`rimeweave.mod_${c.id}.PlayerMotionClient.register();`:""}${containerSources?`rimeweave.mod_${c.id}.ContainerClient.register();`:""}${armorClient ? `rimeweave.mod_${c.id}.ContentArmorClient.register();` : ""}${projectileClient?`rimeweave.mod_${c.id}.ProjectileClient.register();`:""}${particles.length ? `rimeweave.mod_${c.id}.ClientParticles.register();` : ""}${renderers.join("\n")}} }\n`,
    );
    const args = [
      "-classpath",
      join(dir, "gradle", "wrapper", "gradle-wrapper.jar"),
      "org.gradle.wrapper.GradleWrapperMain",
      "remapJar",
      ...(process.env.RIMEWEAVE_OFFLINE === "1" ? ["--offline"] : []),
      "--no-daemon",
    ];
    if (process.env.RIMEWEAVE_GRADLE_NO_PROXY === "1")
      args.push("-Dhttps.proxyHost=", "-Dhttp.proxyHost=");
    try {
      execFileSync("java", args, { cwd: dir, stdio: "inherit", timeout: 900000 });
    } catch (error) {
      throw new Error("Fabric entity compilation failed", { cause: error });
    }
  }
  const out: Files = {};
  for (const [name, bytes] of Object.entries(unzipSync(readFileSync(artifact))))
    if (
      (name.startsWith(packagePath + "/") ||
        name.startsWith("rimeweave/mod_" + c.id + "/EntityEvents") ||
        name.startsWith("rimeweave/mod_" + c.id + "/GameAccess") ||
        name === "rimeweave/mod_" + c.id + "/RWBlockData.class" ||
        name.startsWith("rimeweave/mod_" + c.id + "/GameEvents") ||
        name.startsWith("rimeweave/mod_" + c.id + "/rules/Content") ||
        name.startsWith("rimeweave/mod_" + c.id + "/mixin/view/") ||
        name === "rimeweave/mod_" + c.id + "/mixin/world/ChunkUnloadMixin.class" ||
        name.startsWith("rimeweave/mod_" + c.id + "/Hud") ||
        name.startsWith("rimeweave/mod_" + c.id + "/Fog") ||
        name.startsWith("rimeweave/mod_" + c.id + "/mixin/fog/") ||
        name.startsWith("rimeweave/mod_" + c.id + "/PlayerMotion") ||
        name.startsWith("rimeweave/mod_" + c.id + "/mixin/PlayerMotion") ||
        name.startsWith("rimeweave/mod_" + c.id + "/Container") ||
        name.startsWith("rimeweave/mod_" + c.id + "/UiMotion") ||
        name.startsWith("rimeweave/mod_" + c.id + "/Content") ||
        name.startsWith("rimeweave/mod_" + c.id + "/Particle") ||
        name.startsWith("rimeweave/mod_" + c.id + "/ProjectileClient") ||
        name.startsWith("rimeweave/mod_" + c.id + "/ClientParticles")) &&
      name.endsWith(".class")
    )
      out[name] = bytes;
  if (shutdown) {
    const archive = unzipSync(readFileSync(artifact));
    const entry = Object.entries(archive).find(([name, bytes]) =>
      name.endsWith("refmap.json") && Buffer.from(bytes).toString().includes("ChunkUnloadMixin"));
    if (!entry) throw Error("Fabric chunk unload mixin reference map is missing");
    const refmap = c.id + ".chunk-unload.refmap.json";
    out[refmap] = entry[1];
    out[shutdown.name] = JSON.stringify({ ...shutdown.config, refmap });
  }
  if (fog?.fabric) {
    const archive=unzipSync(readFileSync(artifact));
    const entry=Object.entries(archive).find(([name,bytes])=>name.endsWith("refmap.json")&&Buffer.from(bytes).toString().includes("FogRendererMixin"));
    if(!entry)throw Error("Fabric fog mixin reference map is missing");
    const refmap=c.id+".fog.refmap.json";
    out[refmap]=entry[1];
    out[fog.fabric.name]=JSON.stringify({...fog.fabric.config,refmap});
  }
  if (views) {
    const archive=unzipSync(readFileSync(artifact));
    const entry=Object.entries(archive).find(([name,bytes])=>name.endsWith("refmap.json")&&Buffer.from(bytes).toString().includes("WorldViewMixin"));
    if(!entry)throw Error("Fabric world view mixin reference map is missing");
    const refmap=c.id+".world-view.refmap.json";
    out[refmap]=entry[1];
    out[views.name]=JSON.stringify({...views.config,refmap});
  }
  if(playerMotion){
    const archive=unzipSync(readFileSync(artifact));
    const entry=Object.entries(archive).find(([name,bytes])=>name.endsWith("refmap.json")&&Buffer.from(bytes).toString().includes("PlayerMotionModelMixin"));
    if(!entry)throw Error("Fabric player motion mixin reference map is missing");
    const unique=c.id+".player-motion.refmap.json";
    out[unique]=entry[1];
    out[playerMotion.mixinName]=JSON.stringify({...JSON.parse(playerMotion.mixin),refmap:unique});
  }
  if (!out[packagePath + "/EntityInit.class"] || !out[packagePath + "/EntityClient.class"])
    throw Error("Fabric entity JAR missing generated classes");
  if(rules){
    const archive=unzipSync(readFileSync(artifact));
    const entry=Object.entries(archive).find(([k,v])=>k.endsWith("refmap.json")&&Buffer.from(v).toString().includes(Object.keys(rules.sources)[0]));
    if(!entry)throw Error("Fabric item rules remapping failed");
    const refmap=c.id+".item-rules.refmap.json";
    if (rules.useMovement) {
      // Loom writes client mappings separately from the shared item rules.
      const key = `rimeweave/mod_${c.id}/rules/ContentUseMovementMixin`;
      const client = Object.entries(archive).find(([name, bytes]) =>
        name.endsWith("refmap.json") && Buffer.from(bytes).toString().includes(key));
      if (!client) throw Error("Fabric item use movement remapping failed");
      const commonMap = JSON.parse(Buffer.from(entry[1]).toString());
      const clientMap = JSON.parse(Buffer.from(client[1]).toString());
      commonMap.mappings[key] = clientMap.mappings[key];
      for (const context of Object.keys(clientMap.data))
        commonMap.data[context][key] = clientMap.data[context][key];
      out[refmap] = JSON.stringify(commonMap);
    } else out[refmap] = entry[1];
    out[rules.name]=JSON.stringify({...rules.config,refmap});
  }
  if (projectileClient && !out["rimeweave/mod_" + c.id + "/ProjectileClient.class"])
    throw Error("Fabric entity JAR missing projectile renderer");
  return out;
}

/** Add generated entity classes and loader entrypoints to a Fabric JAR. */
export function applyFabricEntities(
  c: Config,
  entities: EntityPlan[],
  files: Files,
  generated?: Files,
  particles: ParticleAsset[] = [],
  content: ContentDefinitions = emptyContent,
  hud=false,
  worldgen?: string,
): void {
  if (c.mode!=="runtime" && !entities.length && !particles.length && !hasContent(content) && !hud && !worldgen) return;
  const artifacts = generated ?? fabricEntities(c, entities, particles,content,hud,worldgen);
  for (const [path, bytes] of Object.entries(artifacts)) {
    if (Object.keys(files).some((key) => key.toLowerCase() === path.toLowerCase()))
      throw Error("Duplicate generated class: " + path);
    files[path] = bytes;
  }
  const metadata = JSON.parse(String(files["fabric.mod.json"]));
  metadata.entrypoints.main.push(`rimeweave.generated_${c.id}.EntityInit`);
  metadata.entrypoints.client ??= [];
  metadata.entrypoints.client.push(`rimeweave.generated_${c.id}.EntityClient`);
  metadata.depends["fabric-api"] = ">=" + java1211.fabric.api;
  if(files[c.id+".chunk-unload.mixins.json"])metadata.mixins=[...(metadata.mixins??[]),c.id+".chunk-unload.mixins.json"];
  if(content.rendering)metadata.mixins=[...(metadata.mixins??[]),c.id+".world-view.mixins.json"];
  if(content.playerAnimations?.length)metadata.mixins=[...(metadata.mixins??[]),c.id+".player-motion.mixins.json"];
  if(files[c.id+".item-rules.mixins.json"])metadata.mixins=[...(metadata.mixins??[]),c.id+".item-rules.mixins.json"];
  if(files[c.id+".fog.mixins.json"])metadata.mixins=[...(metadata.mixins??[]),c.id+".fog.mixins.json"];
  files["fabric.mod.json"] = JSON.stringify(metadata, null, 2);
  javaParticleResources(particles, files);
  javaContentResources(c,content,files);
}
import {javaItemRules} from "../java/content/item-rules.mts";
