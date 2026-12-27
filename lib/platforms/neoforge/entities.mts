import { javaFogSources } from "../java/render/fog-source.mts";
import type { Fog } from "../../../sdk/worldgen.mts";
import { javaPlayerMotionSources } from "../java/entities/player-motion.mts";
import { java1211 } from "../java/versions/1.21.1.mts";
import { forgeSource } from "../forge/sources.mts";
import { forgeRuntimeSource } from "../forge/runtime.mts";
import { compileForge,forgeClasses } from "../forge/toolchain.mts";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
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

/** Compile native NeoForge entity implementations using official mappings. */
export function applyNeoForgeEntities(
  c: Config,
  entities: EntityPlan[],
  files: Files,
  runtime: boolean,
  particles: ParticleAsset[] = [],
  content: ContentDefinitions = emptyContent,
  hud=false,
  loader:"neoforge"|"forge"="neoforge",
  worldgen?: string,
  fogs: readonly Fog[] = [],
): void {
  const forge=loader==="forge";
  if (!forge&&!runtime && !entities.length && !particles.length && !hasContent(content) && !hud && !worldgen) return;
  const fog = javaFogSources(c.id,fogs,loader);
  const gameSource=runtime?javaGameSource(c.id,!!content.playerAnimations?.length,content.rendering,false,!!fog,content.choices):undefined;
  const gameEvents=runtime?javaGameEventsSource(c.id,"neoforge"):undefined;
  const models=entities.map((entity,index)=>javaEntityModel(c,entity,index,particles));
  for (const e of entities) {
    if (
      e.appearance?.texture !== undefined &&
      (typeof e.appearance.texture !== "string" ||
        !/^[a-z0-9_.-]+:textures\/[a-z0-9_./-]+[.]png$/.test(e.appearance.texture) ||
        e.appearance.texture.split("/").includes(".."))
    )
      throw Error("Invalid Java texture resource location for " + e.id);
  }
  const pkg = "rimeweave.mod_" + c.id;
  const rules=javaItemRules(c.id,content,false,!!gameEvents);
  const playerMotion=javaPlayerMotionSources(c,content.playerAnimations??[],loader);
  const hudSources=hud||content.rendering||content.choices?javaHudSources(c,loader,content.rendering,content.screens,content.itemUses,content.choices):undefined;
  const containerSources=javaContainerSources(c,content,true);
  const uiMotion=hudSources||containerSources?javaUiMotion(c):undefined;
  const projectileClient=javaProjectileSources(c,content,true).client;
  const armorClient=javaArmorClient(c,content,loader);

  const contentSources = hasContent(content)||forge&&runtime ? javaContentSources(c,content,loader) : undefined;
  const particleSources = particles.length ? javaParticleSources(c.id, particles, "neoforge") : undefined;
  const path = pkg.replaceAll(".", "/");
  const localClasspath = !forge && process.env.RIMEWEAVE_NEOFORGE_CLASSPATH_FILE;
  const key = createHash("sha256")
    .update(
      JSON.stringify({
        id: c.id,
        loader,
        ...(forge?{forgeAdapter:forgeRuntimeSource(c,!!entities.length,!!particles.length,hud),forgeSource:forgeSource.toString(),forgeCompiler:compileForge.toString()}:{}),
        toolchain: java1211,
        localClasspath: localClasspath && readFileSync(localClasspath,"utf8"),
        entities,
        ...(entities.length ? {textures:entities.map(entity=>javaEntityTexture(c,entity))} : {}),
        runtime,
        sources: entities.map((entity, index) =>
          javaEntitySource(entity, "Entity" + index, c.id, true),
        ),
        events: javaEntityEventsSource(c.id),
        imports: javaEntityImports,
        gameSource,
        fog,
        worldgen,
        blockData:javaBlockDataSource(c.id),
        gameEvents,
        models,
        playerMotion,rules,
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
  const dir = resolve(c.root, ".rimeweave", loader+"-entities", key);
  const classes = join(dir, "build", "classes", "java", "main", path);
  if (!existsSync(join(dir, ".compiled"))) {
    const src = join(dir, "src", "main", "java", ...pkg.split("."));
    mkdirSync(src, { recursive: true });
    if(rules)for(const [name,source] of Object.entries(rules.sources))writeFileSync(join(src,name+".java"),source);
    if (worldgen) writeFileSync(join(src, "ContentWorldgen.java"), worldgen);
    if(gameSource)writeFileSync(join(src,"GameAccess.java"),gameSource);
    writeFileSync(join(src,"RWBlockData.java"),javaBlockDataSource(c.id));
    if(gameEvents)writeFileSync(join(src,"GameEvents.java"),gameEvents);
    mkdirSync(join(dir, "gradle", "wrapper"), { recursive: true });
    for (const name of ["gradle-wrapper.jar", "gradle-wrapper.properties"])
      copyFileSync(
        join(root, "runtime", "java", "gradle", "wrapper", name),
        join(dir, "gradle", "wrapper", name),
      );
    writeFileSync(
      join(dir, "settings.gradle"),
      "pluginManagement { repositories { gradlePluginPortal(); maven { url = 'https://maven.neoforged.net/releases' } } }\nrootProject.name='entities'\n",
    );
    writeFileSync(
      join(dir, "build.gradle"),
      `plugins { id 'net.neoforged.moddev' version '${java1211.neoforge.plugin}' }\nversion='1.0.0'\nneoForge { version='${java1211.neoforge.version}'; mods { '${c.id}' { sourceSet sourceSets.main } } }\ntasks.withType(JavaCompile).configureEach { options.release=${java1211.java} }\n`,
    );
    writeFileSync(
      join(dir, "gradle.properties"),
      "org.gradle.jvmargs=-Xmx1G\norg.gradle.parallel=false\n",
    );
    if (fog) {
      writeFileSync(join(src,"FogPackets.java"),fog.packets);
      writeFileSync(join(src,"FogClient.java"),fog.client);
    }
    if(playerMotion){
      writeFileSync(join(src,"PlayerMotionPackets.java"),playerMotion.packet);
      writeFileSync(join(src,"PlayerMotionClient.java"),playerMotion.client);
      writeFileSync(join(src,"PlayerMotionModelMixin.java"),playerMotion.modelMixin);
      writeFileSync(join(src,"PlayerMotionHandMixin.java"),playerMotion.handMixin);
      writeFileSync(join(src,"PlayerMotionItemMixin.java"),playerMotion.itemMixin);
    }
    if(hudSources){writeFileSync(join(src,"HudPackets.java"),hudSources.common);writeFileSync(join(src,"HudClient.java"),hudSources.client);}
    if(containerSources){writeFileSync(join(src,"ContainerMenus.java"),containerSources.common);writeFileSync(join(src,"ContainerClient.java"),containerSources.client);}
    if(uiMotion)writeFileSync(join(src,"UiMotion.java"),uiMotion);
    if(projectileClient)writeFileSync(join(src,"ProjectileClient.java"),projectileClient);
    if(armorClient)writeFileSync(join(src,"ContentArmorClient.java"),armorClient);
    if(contentSources) for(const [name,source] of Object.entries(contentSources)) writeFileSync(join(src,name),source);
    if (entities.length) writeFileSync(join(src, "EntityEvents.java"), javaEntityEventsSource(c.id));
    if (particleSources) {
      writeFileSync(join(src, "ParticleEffects.java"), particleSources.common);
      writeFileSync(join(src, "ParticleEffectType.java"), particleSources.typeSource);
      writeFileSync(join(src, "ClientParticles.java"), particleSources.client);
      writeFileSync(join(src, "ParticleClient.java"), particleSources.runtime);
    }
    const defs: string[] = [],
      attrs: string[] = [],
      renders: string[] = [],
      mobs: string[] = [];
    for (const [i, e] of entities.entries()) {
      const cl = `Entity${i}`,
        field = `TYPE_${i}`;
      defs.push(
        `public static final Supplier<EntityType<${cl}>> ${field}=TYPES.register("${e.id}",()->EntityType.Builder.of(${cl}::new,MobCategory.${spawnCategory(e)}).sized(${e.size.width}f,${e.size.height}f).build("${c.id}:${e.id}"));`,
      );
      attrs.push(`event.put(${field}.get(),${cl}.attributes().build());`);
      mobs.push(javaEntitySource(e, cl, c.id, true));
      const model=models[i];
      if(model)writeFileSync(join(src,model.clazz+".java"),`package ${pkg};\n${model.source}`);
      renders.push(
        model?`event.registerEntityRenderer(Entities.${field}.get(),ctx->${model.clazz}.renderer(ctx,Entities.${cl}::rimeweaveState,Entities.${cl}::rimeweaveStateAge,Entities.${cl}::rimeweaveAction,Entities.${cl}::rimeweaveActionAge,ResourceLocation.parse("${javaEntityTexture(c,e)}")));`:`event.registerEntityRenderer(Entities.${field}.get(),ctx->new MobRenderer<Entities.${cl},PigModel<Entities.${cl}>>(ctx,new PigModel<>(ctx.bakeLayer(ModelLayers.PIG)),.5f){@Override public ResourceLocation getTextureLocation(Entities.${cl} x){return ResourceLocation.parse("${javaEntityTexture(c,e)}");}});`,
      );
    }
    writeFileSync(
      join(src, "Entry.java"),
      `package ${pkg};\nimport net.neoforged.bus.api.IEventBus;import net.neoforged.fml.common.Mod;import net.neoforged.fml.loading.FMLEnvironment;import net.neoforged.api.distmarker.Dist;\n@Mod("${c.id}") public final class Entry {public Entry(IEventBus bus){${hudSources?"HudPackets.register(bus);":""}${fog?"FogPackets.register(bus);":""}${playerMotion?"PlayerMotionPackets.register(bus);":""}${containerSources?"ContainerMenus.register(bus);":""}${contentSources ? "ContentInit.register(bus);" : ""}${worldgen ? "ContentWorldgen.register(bus);" : ""}${entities.length ? "Entities.register(bus);" : ""}${particles.length ? "ParticleEffects.register(bus);" : ""}if(FMLEnvironment.dist==Dist.CLIENT) {${hudSources?(forge?"HudClient.register(bus);":"HudClient.register();"):""}${fog?"FogClient.register();":""}${playerMotion?"PlayerMotionClient.register();":""}${containerSources?"ContainerClient.register(bus);":""}${armorClient && !forge ? "ContentArmorClient.register(bus);" : ""}${projectileClient?"ProjectileClient.register(bus);":""}${entities.length ? "ClientEntities.register(bus);" : ""}${particles.length ? "ClientParticles.register(bus);" : ""}}${runtime ? `try{Class.forName("${pkg}.Bootstrap").getMethod("register",String.class,String.class).invoke(null,"neoforge","${c.id}");}catch(ReflectiveOperationException e){throw new IllegalStateException(e);}` : ""}}}\n`,
    );
    writeFileSync(
      join(src, "Entities.java"),
      `package ${pkg};\n${javaEntityImports}\nimport java.util.function.Supplier;import net.minecraft.core.registries.BuiltInRegistries;import net.minecraft.world.entity.*;import net.minecraft.world.entity.ai.attributes.*;import net.minecraft.world.entity.ai.goal.*;import net.minecraft.world.entity.player.Player;import net.minecraft.world.level.Level;import net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.registries.DeferredRegister;import net.neoforged.neoforge.event.entity.EntityAttributeCreationEvent;\npublic class Entities {public static final DeferredRegister<EntityType<?>> TYPES=DeferredRegister.create(BuiltInRegistries.ENTITY_TYPE,"${c.id}");${defs.join("")} public static void register(IEventBus bus){TYPES.register(bus);bus.addListener(Entities::attributes);} public static void attributes(EntityAttributeCreationEvent event){${attrs.join("")}} ${mobs.join("")} }\n`,
    );
    writeFileSync(
      join(src, "ClientEntities.java"),
      `package ${pkg};\nimport net.neoforged.bus.api.IEventBus;import net.neoforged.neoforge.client.event.EntityRenderersEvent;import net.minecraft.client.renderer.entity.MobRenderer;import net.minecraft.client.model.PigModel;import net.minecraft.client.model.geom.ModelLayers;import net.minecraft.resources.ResourceLocation;\npublic class ClientEntities { public static void register(IEventBus bus){bus.addListener(ClientEntities::renderers);} public static void renderers(EntityRenderersEvent.RegisterRenderers event){${renders.join("")}} }\n`,
    );
    if(forge){
      for(const name of readdirSync(src).filter(n=>n.endsWith(".java")))writeFileSync(join(src,name),forgeSource(name,readFileSync(join(src,name),"utf8")));
      if(runtime){
        const adapter=join(dir,"src","main","java","dev","rimeweave");
        mkdirSync(adapter,{recursive:true});
        writeFileSync(join(adapter,"ForgeServerAdapter.java"),forgeRuntimeSource(c,!!entities.length,!!particles.length,hud));
      }
      compileForge(c,dir,files,runtime);
    } else if (localClasspath) {
      // Use an existing NeoForm development classpath with official names.
      // A javac argument file avoids the Windows command-line length limit.
      const output = join(dir, "build", "classes", "java", "main");
      mkdirSync(output, {recursive:true});
      const cp = readFileSync(localClasspath, "utf8").trim().replaceAll("\\", "/");
      if (!cp || /["\r\n]/.test(cp)) throw Error("Expected one NeoForge classpath");
      const inputs = readdirSync(src).filter(n=>n.endsWith(".java")).map(n=>JSON.stringify(join(src,n).replaceAll("\\","/")));
      writeFileSync(join(dir,"sources.args"), ['-classpath "' + cp + '"', ...inputs].join("\n"));
      execFileSync("javac", ["-J-Xms64m","-J-Xmx768m","-J-XX:+UseSerialGC","-proc:none","-encoding","UTF-8","--release","21","-d",output,"@sources.args"], {cwd:dir,stdio:"inherit"});
    }else{
    const args = [
      "-classpath",
      join(dir, "gradle", "wrapper", "gradle-wrapper.jar"),
      "org.gradle.wrapper.GradleWrapperMain",
      "compileJava",
      "--no-daemon",
    ];
    if (process.env.RIMEWEAVE_GRADLE_NO_PROXY === "1")
      args.push("-Dhttps.proxyHost=", "-Dhttp.proxyHost=");
    try {
      execFileSync("java", args, { cwd: dir, stdio: "inherit", timeout: 900000 });
    } catch (e) {
      throw new Error("NeoForge entity compilation failed", { cause: e });
    }
    }
    writeFileSync(join(dir, ".compiled"), "ok\n");
  }
  if(forge)forgeClasses(c,dir,files);
  else for (const name of listClasses(classes)) {
    const key = path + "/" + name;
    if (
      name !== "Entry.class" &&
      Object.keys(files).some((existing) => existing.toLowerCase() === key.toLowerCase())
    )
      throw Error("Duplicate generated class: " + key);
    files[key] = readFileSync(join(classes, name));
  }
  if(playerMotion){
    files[playerMotion.mixinName]=playerMotion.mixin;
    if(forge)files["META-INF/MANIFEST.MF"]="Manifest-Version: 1.0\r\nMixinConfigs: "+playerMotion.mixinName+"\r\n\r\n";
    else files["META-INF/neoforge.mods.toml"]=String(files["META-INF/neoforge.mods.toml"])+"\n[[mixins]]\nconfig = "+JSON.stringify(playerMotion.mixinName)+"\n";
  }
  if(rules){
    files[rules.name]=JSON.stringify(rules.config);
    if(forge)files["META-INF/MANIFEST.MF"]="Manifest-Version: 1.0\r\nMixinConfigs: "+[playerMotion?.mixinName,rules.name].filter(Boolean).join(",")+"\r\n\r\n";
    else files["META-INF/neoforge.mods.toml"]=String(files["META-INF/neoforge.mods.toml"])+"\n[[mixins]]\nconfig = "+JSON.stringify(rules.name)+"\n";
  }
  javaParticleResources(particles, files);
  javaContentResources(c,content,files);
}

import {javaItemRules} from "../java/content/item-rules.mts";
function listClasses(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? listClasses(join(dir, entry.name)).map(name => entry.name + "/" + name)
    : entry.name.endsWith(".class") ? [entry.name] : []);
}
