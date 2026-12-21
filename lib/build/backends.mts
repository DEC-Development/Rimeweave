import { itemUseBindings } from "../compiler/rules/commands.mts";
import type { Action } from "../../sdk/index.mts";
import { compileModelRigs } from "../compiler/entities/model-rig.mts";
import { compilePlayerClips } from "../compiler/entities/player-animation.mts";
import { bedrockScreens } from "../platforms/bedrock/screen.mts";
import { compileScreens, screenTextures } from "../compiler/ui/screen.mts";
import { bedrockPlayerAnimations } from "../platforms/bedrock/player-animation.mts";
import { validateDamageType } from "../../sdk/combat.mts";
import { bedrockWorldgen } from "../platforms/bedrock/worldgen.mts";
import { bedrockRuntime } from "../platforms/bedrock/runtime.mts";
import { bundleJavaRuntime } from "../platforms/java/script.mts";
import { javaV8Runtime } from "../platforms/java/v8.mts";
import { java } from "../platforms/java/pack.mts";
import { bedrock } from "../platforms/bedrock/pack.mts";
import { neteaseWorldgen } from "../platforms/netease/worldgen.mts";
import { neteaseScreens } from "../platforms/netease/screen.mts";
import { netease } from "../platforms/netease/pack.mts";
import { applyFabricEntities, fabricEntities } from "../platforms/fabric/entities.mts";
import { applyNeoForgeEntities } from "../platforms/neoforge/entities.mts";
import { loadEntities } from "../compiler/entities/registry.mts";
import { loadJavaParticles } from "../compiler/particles/assets.mts";
import { loadParticleDefinitions, serializeBedrockParticle } from "../compiler/particles/registry.mts";
import { validateContent } from "../compiler/content.mts";
import { hasContent } from "../platforms/java/content-source.mts";
import { neteaseStorageResources } from "../platforms/netease/storage.mts";
import { neteaseContent } from "../platforms/netease/content.mts";
import { placementResources } from "../compiler/blocks/placement.mts";
import { bedrockContent } from "../platforms/bedrock/content.mts";
import { validateHuds } from "../compiler/ui/validate.mts";
import { bedrockBossBars } from "../platforms/bedrock/boss-bars.mts";
import { bedrockHuds } from "../platforms/bedrock/hud.mts";
import { bedrockContainerScreens } from "../platforms/bedrock/container-ui.mts";
import { bedrockEntities } from "../platforms/bedrock/entities.mts";
import { javaDimensions } from "../platforms/java/worldgen.mts";
import { javaStatusResources } from "../platforms/java/status.mts";
import { javaDamageTypes } from "../platforms/java/damage-types.mts";
import { recipeResources } from "../platforms/recipes.mts";
import { lootResources } from "../platforms/loot.mts";
import { validateLootTables } from "../compiler/loot/validate.mts";
import { resources } from "./resources.mts";
import { isJavaTarget } from "../project/config.mts";
import { leviArtifact } from "../platforms/levilamina/pack.mts";

import type { CompileContext, CompilerBackend, CompiledArtifact } from "./backend.mts";

// These implementations own their native API family, dependency pins and resource formats.
const releases = { fabric: "1.21.1", neoforge: "1.21.1", forge:"1.21.1", bedrock: "1.21.50", netease: "1.19.50", levilamina:"1.21.120" } as const;
export const builtinBackends: readonly CompilerBackend[] = Object.entries(releases).map(([target, minecraft]) => ({
  apiVersion: 1,
  id: target + "-" + minecraft,
  target: target as CompilerBackend["target"],
  versions: target==="bedrock"?[minecraft,"1.21.120","1.26.32","1.26.50","1.26.70"]:[minecraft],
  defaultVersion: minecraft,
  compile: compileBuiltin,
}));

async function compileBuiltin({ config: c, target: t, minecraft, declarations, rules: ir }: CompileContext,scheduleRules=true):Promise<CompiledArtifact> {
  if (minecraft !== releases[t] && !(t==="bedrock"&&["1.21.120","1.26.32","1.26.50","1.26.70"].includes(minecraft))) throw Error("Built-in backend does not implement " + t + " " + minecraft);
  c={...c,resolvedMinecraft:minecraft};
  if (declarations.rendering && t === "levilamina" && c.levilaminaRuntime === "node")
    throw Error("World rendering on LeviLamina requires the Script API runtime");
  if(t==="levilamina")return leviArtifact(c,declarations,ir,(config,declarations,rules)=>compileBuiltin({config,target:"bedrock",minecraft,cacheDirectory:"",declarations,rules},false));
  if (c.mode === "runtime") {
    const unavailable = c.targets.filter((t) => t === "netease");
    if (unavailable.length) throw Error("Runtime not yet available for: " + unavailable.join(", "));
  }
  if (declarations.rendering && c.mode !== "runtime") throw Error("World rendering requires runtime mode");
  const content = validateContent(c,declarations);
  if(content.dimensions?.length && (t==="forge"||t==="bedrock"&&!["1.26.32","1.26.50","1.26.70"].includes(minecraft)))throw Error("World generation requires Bedrock 1.26.32+, NetEase, Fabric or NeoForge");
  if(content.playerAnimations?.length)compilePlayerClips(c,content.playerAnimations);
  const damageIds=new Set<string>();
  for(const type of declarations.damageTypes){validateDamageType(type);if(damageIds.has(type.id))throw Error("Duplicate damage type: "+type.id);damageIds.add(type.id);}
  const definitions = validateHuds(c, declarations.huds);
  const huds = definitions.filter(hud => !hud.screen);
  const screens = compileScreens(definitions);
  if (screens.length) content.screens = screens;
  function checkScreenReferences(actions: Action[]) {
    for (const action of actions) {
      if (action.op === "if") checkScreenReferences(action.actions);
      if (action.op === "openScreen" && !screens.some(plan => plan.id === action.id))
        throw Error("Unknown screen: " + action.id);
    }
  }
  if (ir) {
    for (const rule of ir.rules) checkScreenReferences(rule.actions);
    content.itemUses = itemUseBindings(ir).map(({ item, fn }) => ({ item, fn }));
  }
  const needsBridge = !!definitions.length || !!content.itemUses?.length;
  const entities = await loadEntities(c, declarations.entities);
  content.modelRigs = compileModelRigs(c, entities);
  validateLootTables(c,declarations.lootTables,content,entities);
  for (const entity of entities) for (const goal of [...entity.behaviors??[],...Object.values(entity.stateMachine?.states??{}).flatMap(state=>state.behaviors??[])]) {
    if ("targets" in goal) for (const target of goal.targets) if (target.includes(":") && !entities.some(candidate=>`${c.id}:${candidate.id}`===target)) throw Error("Namespaced AI targets must be registered entities: "+target);
    if (goal.kind === "openDoor" && entity.navigation && entity.navigation !== "walk") throw Error("Door navigation requires walking: "+entity.id);
    if(goal.kind==="summon"&&!entities.some(candidate=>`${c.id}:${candidate.id}`===goal.entity))throw Error("Summon requires a registered entity: "+goal.entity);
  }
  for(const entity of entities)for(const goal of [...entity.behaviors??[],...Object.values(entity.stateMachine?.states??{}).flatMap(state=>state.behaviors??[])])if(goal.kind==="rangedAttack"&&!content.projectiles?.some(projectile=>`${c.id}:${projectile.id}`===goal.projectile))throw Error("Ranged AI requires a registered projectile: "+goal.projectile);
  for (const projectile of content.projectiles ?? []) if (entities.some(entity=>entity.id===projectile.id)) throw Error("Projectile conflicts with entity: " + projectile.id);
  const entityIds=new Set([...entities.map(entity=>entity.id),...(content.projectiles??[]).map(projectile=>projectile.id)]);
  for(const block of content.blocks)if((block.container||block.blockEntity)&&entityIds.has("rw_storage_"+block.id))throw Error("Block entity identifier conflicts: "+block.id);
  const particleDefinitions = await loadParticleDefinitions(c, declarations.particles);
  if (t === "bedrock" && content.rendering && particleDefinitions.some(p => p.id === c.id + ":rw_surface" || p.id.startsWith(c.id + ":rw_surface_")))
    throw Error("Particle ID " + c.id + ":rw_surface is reserved for world rendering");
  const particles = c.targets.some(isJavaTarget) ? loadJavaParticles(c, particleDefinitions) : [];
  const nativeEntityIds = entities.map(entity => entity.id);
  const generatedFabric =
    c.targets.includes("fabric") && (c.mode === "runtime" || entities.length || particles.length || hasContent(content) || needsBridge) ? fabricEntities(c, entities, particles,content,needsBridge) : undefined;
  const isJava = isJavaTarget(t);
  const files =
    c.mode === "runtime"
      ? isJava
        ? {
            ...java(c, { schema: 1, rules: [] }, t, true),
            ...javaV8Runtime(c, await bundleJavaRuntime(c, nativeEntityIds,content)),
          }
        : await bedrockRuntime(c, nativeEntityIds,content,false,entities)
      : isJava
        ? java(c, ir!, t)
        : t === "netease"
          ? netease(c, ir!,huds,content)
          : bedrock(c, ir!, "bedrock",scheduleRules);
  if (t === "bedrock" || t === "netease") {
    bedrockEntities(c, entities, files, t,particleDefinitions);
    if(t==="bedrock"){
      bedrockContent(c,content,files);
      if(content.dimensions?.length)await bedrockWorldgen(c,content.dimensions,files);
      if(c.mode!=="runtime"&&(content.effects?.length||content.enchantments?.length)){
        const bundle=await bedrockRuntime(c,[],content,true),prefix=c.id+"_BP/scripts/";
        files[prefix+"status.js"]=String(bundle[prefix+"main.js"]).replace("sourceMappingURL=main.js.map","sourceMappingURL=status.js.map");
        files[prefix+"status.js.map"]=bundle[prefix+"main.js.map"];
        files[prefix+"main.js"]=String(files[prefix+"main.js"])+'\nimport "./status.js";\n';
      }
    }
    else neteaseContent(c,content,files);
    bedrockHuds(c,huds,files,t==="bedrock"?c.id+"_RP":"resource_pack");
    bedrockPlayerAnimations(c,content.playerAnimations??[],files,t==="bedrock"?c.id+"_RP":"resource_pack");
    if(t==="bedrock")bedrockContainerScreens(c,content,files);
    if(t==="netease")neteaseStorageResources(c,content,files);
    for (const definition of particleDefinitions) {
      const prefix = t === "bedrock" ? c.id + "_RP" : "resource_pack";
      const path = `${prefix}/particles/rimeweave/${definition.id.replace(":", "/")}.particle.json`;
      files[path] = serializeBedrockParticle(definition);
    }
  }
  if (t === "fabric" && (c.mode === "runtime" || entities.length || particles.length || hasContent(content) || needsBridge))
    applyFabricEntities(c, entities, files, generatedFabric, particles,content,needsBridge);
  if (t === "neoforge") applyNeoForgeEntities(c, entities, files, c.mode === "runtime", particles,content,needsBridge);
  if (t === "forge") applyNeoForgeEntities(c,entities,files,c.mode==="runtime",particles,content,needsBridge,"forge");
  recipeResources(c,content,t,files);
  lootResources(c,t,declarations.lootTables,content,entities,files);
  if(isJava){javaDamageTypes(c,declarations.damageTypes,files);javaStatusResources(c,content,files);}
  if(t==="netease" && content.dimensions?.length)neteaseWorldgen(c.root,c.id,content.dimensions,files);
  if(isJava && content.dimensions?.length)javaDimensions(c.id,content.dimensions,files);
  const textureRoot=isJava ? "assets/"+c.id : t==="bedrock" ? c.id+"_RP" : "resource_pack";
  for(const [path,pixels] of screenTextures(screens)) files[textureRoot+"/"+path]=pixels;
  placementResources(c,files,new Set(content.blocks.map(b=>c.id+":"+b.id)));
  resources(c, t, files);
  if (t === "bedrock" || t === "netease") bedrockBossBars(c.id, entities, files, textureRoot);
  if(t==="bedrock")bedrockScreens(c,screens,files);
  if(t==="netease")neteaseScreens(c,screens,files);
  return {
    files,
    extension: isJava ? "jar" as const : t === "bedrock" ? "mcaddon" as const : "zip" as const,
    ...(isJava && c.mode === "runtime" ? { classifier: `v8-${process.platform}-${process.arch}` } : {}),
  };
}
