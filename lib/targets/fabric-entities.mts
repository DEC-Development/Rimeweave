import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { unzipSync } from "fflate";
import type { EntityDefinition } from "../../sdk/entity.mts";
import type { Config, Files } from "../types.mts";

/** Compile mapped Minecraft classes with Loom, then package intermediary bytecode. */
export function fabricEntities(c: Config, entities: EntityDefinition[]): Files {
  if (!entities.length) return {};
  for (const entity of entities) {
    if (!entity.java || entity.java.model !== "pig")
      throw Error("Fabric entity " + entity.id + " needs java: { model: 'pig' } for its renderer");
    if (
      entity.java.texture !== undefined &&
      (typeof entity.java.texture !== "string" ||
        !/^[a-z0-9_.-]+:textures\/[a-z0-9_./-]+[.]png$/.test(entity.java.texture) ||
        entity.java.texture.split("/").includes(".."))
    )
      throw Error("Invalid Java texture resource location for " + entity.id);
  }
  const pkg = "rimeweave.generated_" + c.id;
  const packagePath = pkg.replaceAll(".", "/");
  const digest = createHash("sha256")
    .update(JSON.stringify({ id: c.id, entities, generator: 1 }))
    .digest("hex")
    .slice(0, 20);
  const root = resolve(import.meta.dirname, "../..");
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
      `plugins { id 'fabric-loom' version '1.10.5' }\nversion='1.0.0'\nloom { splitEnvironmentSourceSets(); mods { '${c.id}' { sourceSet sourceSets.main; sourceSet sourceSets.client } } }\ndependencies { minecraft 'com.mojang:minecraft:1.21.1'; mappings loom.officialMojangMappings(); modImplementation 'net.fabricmc:fabric-loader:0.16.14'; modImplementation 'net.fabricmc.fabric-api:fabric-api:0.116.12+1.21.1' }\ntasks.withType(JavaCompile).configureEach { options.release=21 }\n`,
    );
    writeFileSync(
      join(dir, "src", "main", "resources", "fabric.mod.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: c.id,
        version: "1.0.0",
        environment: "*",
        entrypoints: { main: [pkg + ".EntityInit"], client: [pkg + ".EntityClient"] },
        depends: {
          fabricloader: ">=0.16.14",
          minecraft: "1.21.1",
          "fabric-api": "*",
          java: ">=21",
        },
      }),
    );
    const registrations: string[] = [];
    const attributes: string[] = [];
    const renderers: string[] = [];
    for (const [index, e] of entities.entries()) {
      const clazz = "Entity" + index,
        constant = "TYPE_" + index;
      const goal = (e.behaviors ?? [])
        .map((b) =>
          b.kind === "wander"
            ? `goalSelector.addGoal(${b.priority}, new RandomStrollGoal(this, ${b.speedMultiplier ?? 1}));`
            : `goalSelector.addGoal(${b.priority}, new LookAtPlayerGoal(this, Player.class, ${b.distance ?? 8}f, ${b.probability ?? 0.02}f));`,
        )
        .join("\n");
      writeFileSync(
        join(main, clazz + ".java"),
        `package ${pkg};\nimport net.minecraft.world.entity.*;\nimport net.minecraft.world.entity.ai.attributes.*;\nimport net.minecraft.world.entity.ai.goal.*;\nimport net.minecraft.world.entity.player.Player;\nimport net.minecraft.world.level.Level;\npublic class ${clazz} extends PathfinderMob { public ${clazz}(EntityType<? extends PathfinderMob> type,Level level){super(type,level);${e.gravity === false ? "setNoGravity(true);" : ""}} public static AttributeSupplier.Builder attributes(){return PathfinderMob.createMobAttributes().add(Attributes.MAX_HEALTH,${e.health}).add(Attributes.MOVEMENT_SPEED,${e.movement ?? 0});} @Override protected void registerGoals(){${goal}} }\n`,
      );
      registrations.push(
        `public static final EntityType<${clazz}> ${constant} = Registry.register(BuiltInRegistries.ENTITY_TYPE,ResourceLocation.fromNamespaceAndPath("${c.id}","${e.id}"),EntityType.Builder.of(${clazz}::new,MobCategory.CREATURE).sized(${e.size.width}f,${e.size.height}f).build("${c.id}:${e.id}"));`,
      );
      attributes.push(
        `FabricDefaultAttributeRegistry.register(${constant},${clazz}.attributes());`,
      );
      const texture = e.java!.texture ?? "minecraft:textures/entity/pig/pig.png";
      renderers.push(
        `EntityRendererRegistry.register(EntityInit.${constant}, context -> new MobRenderer<${clazz},PigModel<${clazz}>>(context,new PigModel<>(context.bakeLayer(ModelLayers.PIG)),.5f) { @Override public ResourceLocation getTextureLocation(${clazz} entity){return ResourceLocation.parse("${texture}");} });`,
      );
    }
    writeFileSync(
      join(main, "EntityInit.java"),
      `package ${pkg};\nimport net.fabricmc.api.ModInitializer;import net.fabricmc.fabric.api.object.builder.v1.entity.FabricDefaultAttributeRegistry;import net.minecraft.core.Registry;import net.minecraft.core.registries.BuiltInRegistries;import net.minecraft.resources.ResourceLocation;import net.minecraft.world.entity.*;\npublic class EntityInit implements ModInitializer { ${registrations.join("\n")} public void onInitialize(){${attributes.join("\n")}} }\n`,
    );
    writeFileSync(
      join(client, "EntityClient.java"),
      `package ${pkg};\nimport net.fabricmc.api.ClientModInitializer;import net.fabricmc.fabric.api.client.rendering.v1.EntityRendererRegistry;import net.minecraft.client.renderer.entity.MobRenderer;import net.minecraft.client.model.PigModel;import net.minecraft.client.model.geom.ModelLayers;import net.minecraft.resources.ResourceLocation;\npublic class EntityClient implements ClientModInitializer { public void onInitializeClient(){${renderers.join("\n")}} }\n`,
    );
    const args = [
      "-classpath",
      join(dir, "gradle", "wrapper", "gradle-wrapper.jar"),
      "org.gradle.wrapper.GradleWrapperMain",
      "remapJar",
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
    if (name.startsWith(packagePath + "/") && name.endsWith(".class")) out[name] = bytes;
  if (!out[packagePath + "/EntityInit.class"] || !out[packagePath + "/EntityClient.class"])
    throw Error("Fabric entity JAR missing generated classes");
  return out;
}

/** Add generated entity classes and loader entrypoints to a Fabric JAR. */
export function applyFabricEntities(
  c: Config,
  entities: EntityDefinition[],
  files: Files,
  generated?: Files,
): void {
  if (!entities.length) return;
  const artifacts = generated ?? fabricEntities(c, entities);
  for (const [path, bytes] of Object.entries(artifacts)) {
    if (Object.keys(files).some((key) => key.toLowerCase() === path.toLowerCase()))
      throw Error("Duplicate generated class: " + path);
    files[path] = bytes;
  }
  const metadata = JSON.parse(String(files["fabric.mod.json"]));
  metadata.entrypoints.main.push(`rimeweave.generated_${c.id}.EntityInit`);
  metadata.entrypoints.client ??= [];
  metadata.entrypoints.client.push(`rimeweave.generated_${c.id}.EntityClient`);
  metadata.depends["fabric-api"] = ">=0.116.12+1.21.1";
  files["fabric.mod.json"] = JSON.stringify(metadata, null, 2);
}
