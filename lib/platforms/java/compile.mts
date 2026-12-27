import { compileJavaSpawning } from "./spawning.mts";
import type { CompiledArtifact, Files } from "../../build/artifacts.mts";
import { loadJavaParticles } from "../../compiler/particles/assets.mts";
import type { PreparedContent } from "../../compiler/prepare.mts";
import type { Config } from "../../project/types.mts";
import { applyFabricEntities, fabricEntities } from "../fabric/entities.mts";
import { applyNeoForgeEntities } from "../neoforge/entities.mts";
import { hasContent } from "./content-source.mts";
import { javaDamageTypes } from "./damage-types.mts";
import { java } from "./pack.mts";
import { bundleJavaRuntime } from "./script.mts";
import { javaStatusResources } from "./status.mts";
import { javaV8Runtime } from "./v8.mts";
import { compileJavaWorldgen } from "./vanilla-worldgen.mts";
import { javaDimensions } from "./worldgen.mts";

export async function compileJava(
  c: Config,
  target: "fabric" | "neoforge" | "forge",
  plan: PreparedContent,
): Promise<CompiledArtifact> {
  const { content, rules } = plan;
  if (target === "forge" && content.dimensions?.length)
    throw Error("World generation requires Bedrock 1.26.32+, NetEase, Fabric or NeoForge");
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
        ...javaV8Runtime(c, await bundleJavaRuntime(c, entities.map((e) => e.id), content, target === "fabric")),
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
  if (content.dimensions?.length) javaDimensions(c.id, content.dimensions, files);
  for (const [path, resource] of Object.entries(worldgenFiles)) {
    if (Object.hasOwn(files, path)) throw Error("Duplicate resource: " + path);
    files[path] = resource;
  }
  return {
    files,
    extension: "jar",
    ...(runtime ? { classifier: `v8-${process.platform}-${process.arch}` } : {}),
  };
}
