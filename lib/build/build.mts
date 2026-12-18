import { validateDamageType } from "../../sdk/combat.mts";
import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { bedrockRuntime } from "../platforms/bedrock/runtime.mts";
import { bundleJavaRuntime } from "../platforms/java/script.mts";
import { javaV8Runtime } from "../platforms/java/v8.mts";
import { java } from "../platforms/java/pack.mts";
import { bedrock } from "../platforms/bedrock/pack.mts";
import { netease } from "../platforms/netease/pack.mts";
import { compile } from "../compiler/rules/compile.mts";
import { config } from "../project/config.mts";
import { check } from "../project/check.mts";
import { applyFabricEntities, fabricEntities } from "../platforms/fabric/entities.mts";
import { applyNeoForgeEntities } from "../platforms/neoforge/entities.mts";
import { loadEntities } from "../compiler/entities/registry.mts";
import { loadJavaParticles } from "../compiler/particles/assets.mts";
import { loadParticleDefinitions, serializeBedrockParticle } from "../compiler/particles/registry.mts";
import { validateContent } from "../compiler/content.mts";
import { hasContent } from "../platforms/java/content-source.mts";
import { neteaseStorageResources } from "../platforms/netease/storage.mts";
import { neteaseContent } from "../platforms/netease/content.mts";
import { bedrockContent } from "../platforms/bedrock/content.mts";
import { validateHuds } from "../compiler/ui/validate.mts";
import { bedrockHuds } from "../platforms/bedrock/hud.mts";
import { discoverDeclarations } from "../compiler/declarations.mts";
import { bedrockEntities } from "../platforms/bedrock/entities.mts";
import { javaDamageTypes } from "../platforms/java/damage-types.mts";
import { recipeResources } from "../platforms/recipes.mts";
import { resources } from "./resources.mts";
import type { Files } from "./artifacts.mts";

function archive(files: Files) {
  const entries = Object.fromEntries(
    Object.entries(files).map(([name, value]) => [
      name,
      typeof value === "string" ? strToU8(value) : value,
    ]),
  );
  return zipSync(entries, { level: 6, mtime: new Date(2000, 0, 1) });
}

export async function build(root: string, target?: string, typecheck = true) {
  const start = performance.now();
  const c = config(root, target);
  if (typecheck) check(root);
  if (c.mode === "runtime") {
    const unavailable = c.targets.filter((t) => t === "netease");
    if (unavailable.length) throw Error("Runtime not yet available for: " + unavailable.join(", "));
  }
  const declarations = await discoverDeclarations(c);
  const content = validateContent(c,declarations);
  const damageIds=new Set<string>();
  for(const type of declarations.damageTypes){validateDamageType(type);if(damageIds.has(type.id))throw Error("Duplicate damage type: "+type.id);damageIds.add(type.id);}
  const huds=validateHuds(c,declarations.huds);
  const entities = await loadEntities(c, declarations.entities);
  for(const entity of entities)for(const goal of [...entity.behaviors??[],...Object.values(entity.stateMachine?.states??{}).flatMap(state=>state.behaviors??[])])if(goal.kind==="rangedAttack"&&!content.projectiles?.some(projectile=>`${c.id}:${projectile.id}`===goal.projectile))throw Error("Ranged AI requires a registered projectile: "+goal.projectile);
  for (const projectile of content.projectiles ?? []) if (entities.some(entity=>entity.id===projectile.id)) throw Error("Projectile conflicts with entity: " + projectile.id);
  const entityIds=new Set([...entities.map(entity=>entity.id),...(content.projectiles??[]).map(projectile=>projectile.id)]);
  for(const block of content.blocks)if(block.container&&entityIds.has("rw_storage_"+block.id))throw Error("Container backing entity identifier conflicts: "+block.id);
  const particleDefinitions = await loadParticleDefinitions(c, declarations.particles);
  const particles = c.targets.some(t => t === "fabric" || t === "neoforge") ? loadJavaParticles(c, particleDefinitions) : [];
  const nativeEntityIds = entities.map(entity => entity.id);
  const generatedFabric =
    c.targets.includes("fabric") && (c.mode === "runtime" || entities.length || particles.length || hasContent(content) || huds.length) ? fabricEntities(c, entities, particles,content,!!huds.length) : undefined;
  const ir = c.mode === "runtime" ? undefined : await compile(c);
  const dist = join(root, "dist");
  const outputs = await Promise.all(
    c.targets.map(async (t) => {
      const isJava = t === "fabric" || t === "neoforge";
      const files =
        c.mode === "runtime"
          ? isJava
            ? {
                ...java(c, { schema: 1, rules: [] }, t, true),
                ...javaV8Runtime(c, await bundleJavaRuntime(c, nativeEntityIds)),
              }
            : await bedrockRuntime(c, nativeEntityIds,content)
          : isJava
            ? java(c, ir!, t)
            : t === "netease"
              ? netease(c, ir!,huds,content)
              : bedrock(c, ir!, "bedrock");
      if (t === "bedrock" || t === "netease") {
        bedrockEntities(c, entities, files, t);
        if(t==="bedrock")bedrockContent(c,content,files);
        else neteaseContent(c,content,files);
        bedrockHuds(c,huds,files,t==="bedrock"?c.id+"_RP":"resource_pack");
        if(t==="netease")neteaseStorageResources(c,content,files);
        for (const definition of particleDefinitions) {
          const prefix = t === "bedrock" ? c.id + "_RP" : "resource_pack";
          const path = `${prefix}/particles/rimeweave/${definition.id.replace(":", "/")}.particle.json`;
          files[path] = serializeBedrockParticle(definition);
        }
      }
      if (t === "fabric" && (c.mode === "runtime" || entities.length || particles.length || hasContent(content) || huds.length))
        applyFabricEntities(c, entities, files, generatedFabric, particles,content,!!huds.length);
      if (t === "neoforge") applyNeoForgeEntities(c, entities, files, c.mode === "runtime", particles,content,!!huds.length);
      recipeResources(c,content,t,files);
      if(isJava)javaDamageTypes(c,declarations.damageTypes,files);
      resources(c, t, files);
      const ext = isJava ? "jar" : t === "bedrock" ? "mcaddon" : "zip";
      const platform =
        isJava && c.mode === "runtime"
          ? `-v8-${process.platform}-${process.arch}`
          : "";
      const path = join(dist, c.id + "-" + c.version + "-" + t + platform + "." + ext);
      return { path, bytes: archive(files) };
    }),
  );
  mkdirSync(dist, { recursive: true });
  for (const { path, bytes } of outputs) {
    const tmp = path + "." + process.pid + ".tmp";
    writeFileSync(tmp, bytes);
    renameSync(tmp, path);
    console.log("  " + path);
  }
  mkdirSync(join(root, ".rimeweave"), { recursive: true });
  if (ir) writeFileSync(join(root, ".rimeweave", "rules.json"), JSON.stringify(ir, null, 2));
  console.log("Built " + outputs.length + " in " + Math.round(performance.now() - start) + " ms");
  return outputs.map((o) => o.path);
}
