import { compileJavaSpawning } from "./entities/spawning.mts";
import type { CompiledArtifact, Files } from "../../build/artifacts.mts";
import { loadJavaParticles } from "../../compiler/particles/assets.mts";
import type { PreparedContent } from "../../compiler/prepare.mts";
import type { Config } from "../../project/types.mts";
import { applyFabricEntities, fabricEntities } from "../fabric/entities.mts";
import { applyNeoForgeEntities } from "../neoforge/entities.mts";
import { hasContent } from "./content/content-source.mts";
import { javaDamageTypes } from "./content/damage-types.mts";
import { java } from "./pack.mts";
import { bundleJavaRuntime } from "./script.mts";
import { javaStatusResources } from "./content/status.mts";
import { javaJvmRuntime } from "./runtime/jvm.mts";
import { compileJavaWorldgen } from "./worldgen/vanilla-worldgen.mts";
import { bakeTemplates, bakedStructures } from "../structures/templates.mts";
import { convertMcstructure } from "./structure-nbt.mts";
import { javaDimensions } from "./worldgen.mts";

export async function compileJava(
  c: Config,
  target: "fabric" | "neoforge" | "forge",
  plan: PreparedContent,
): Promise<CompiledArtifact> {
  const { content, rules } = plan;
  const worldgenFiles: Files = {};
  const spawning = compileJavaSpawning(c.id, target, plan.spawning ?? [], worldgenFiles);
  const entities = plan.entities.map(entity => {
    const spawn = spawning.get(entity.id);
    return spawn ? { ...entity, spawn } : entity;
  });
  const worldgen = plan.worldgen && compileJavaWorldgen(c, target, plan.worldgen, worldgenFiles);
  const runtime = c.mode === "runtime";
  const fogs = runtime ? plan.fogs ?? [] : [];
  const particles = loadJavaParticles(c, plan.particles);
  const needsBridge = !!(plan.huds.length || plan.screens.length || content.itemUses?.length || content.choices);
  const generateFabric = target === "fabric" &&
    (runtime || entities.length || particles.length || hasContent(content) || needsBridge || worldgen);
  const generated = generateFabric
    ? fabricEntities(c, entities, particles, content, needsBridge, worldgen, fogs)
    : undefined;
  const files = runtime
    ? {
        ...java(c, { schema: 1, rules: [] }, target, true),
        ...javaJvmRuntime(c, await bundleJavaRuntime(c, entities.map((e) => e.id), content, target === "fabric")),
      }
    : java(c, rules!, target);
  if (target === "fabric") {
    if (generateFabric)
      applyFabricEntities(c, entities, files, generated, particles, content, needsBridge, worldgen);
  } else {
    applyNeoForgeEntities(c, entities, files, runtime, particles, content, needsBridge, target, worldgen, fogs);
  }
  // Minecraft 1.21.1 checks this tag in LivingEntity.canBreatheUnderwater.
  const aquatic = entities
    .filter((e) => e.navigation === "swim" || e.navigation === "amphibious")
    .map((e) => c.id + ":" + e.id);
  if (aquatic.length)
    files["data/minecraft/tags/entity_type/can_breathe_under_water.json"] = JSON.stringify({ replace: false, values: aquatic });
  javaDamageTypes(c, plan.damageTypes, files);
  javaStatusResources(c, content, files);
  if (content.dimensions?.length) {
    javaDimensions(c.id, content.dimensions, files);
    // Share shard boundaries with the script generator, including the native block entities.
    for (const w of content.dimensions) {
      for (const [name, data] of Object.entries(bakedStructures(c.root, w, true))) {
        files[`data/${c.id}/structure/${w.id}/${name}.nbt`] = convertMcstructure(Buffer.from(data), c.id);
      }
    }
  }
  for (const { dimension, templates } of content.landmarks ?? []) {
    for (const [name, data] of Object.entries(bakeTemplates(c.root, [{ variants: templates }]))) {
      files[`data/${c.id}/structure/${dimension}/${name}.nbt`] = convertMcstructure(Buffer.from(data), c.id);
    }
  }
  for (const [path, resource] of Object.entries(worldgenFiles)) {
    if (Object.hasOwn(files, path)) throw Error("Duplicate resource: " + path);
    files[path] = resource;
  }
  return {
    files,
    extension: "jar",
    ...(runtime ? { classifier: `aot-${process.platform}-${process.arch}` } : {}),
  };
}
