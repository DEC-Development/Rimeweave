import { bedrockFog } from "./worldgen/fog.mts";
import { addBedrockSpawning } from "./entities/spawning.mts";
import type { CompiledArtifact, Files } from "../../build/artifacts.mts";
import { serializeBedrockParticle } from "../../compiler/particles/registry.mts";
import type { PreparedContent } from "../../compiler/prepare.mts";
import type { Config } from "../../project/types.mts";
import { compareVersions } from "../../project/versions.mts";
import { neteaseContent } from "../netease/content/content.mts";
import { netease } from "../netease/pack.mts";
import { neteaseScreens } from "../netease/ui/screen.mts";
import { neteaseStorageResources } from "../netease/ui/storage.mts";
import { neteaseWorldgen } from "../netease/worldgen.mts";
import { bedrockBossBars } from "./ui/boss-bars.mts";
import { bedrockContainerScreens } from "./storage/container-ui.mts";
import { bedrockContent } from "./content/content.mts";
import { bedrockEntities } from "./entities/entities.mts";
import { bedrockHuds } from "./ui/hud.mts";
import { bedrock } from "./pack.mts";
import { patchPlayerScale } from "./entities/player-scale.mts";
import { bedrockPlayerAnimations } from "./entities/player-animation.mts";
import { bedrockRuntime } from "./runtime.mts";
import { bedrockScreens } from "./ui/screen.mts";
import { bedrockVersion } from "./version.mts";
import { bakeTemplates } from "../structures/templates.mts";
import { bedrockWorldgen } from "./worldgen.mts";
import { compileVanillaWorldgen } from "./vanilla-worldgen.mts";

async function compileAddon(c: Config, plan: PreparedContent, scheduleRules: boolean) {
  const { content, entities, particles, rules } = plan;
  if (content.dimensions?.length && compareVersions(bedrockVersion(c), "1.26.32") < 0)
    throw Error("World generation requires Bedrock 1.26.32+, NetEase, Fabric or NeoForge");
  if(content.worldViews && entities.some(e=>e.id==="rw_world_view"))throw Error("Reserved entity: "+c.id+":rw_world_view");
  const surface = c.id + ":rw_surface";
  if (content.rendering && particles.some((p) => p.id === surface || p.id.startsWith(surface + "_")))
    throw Error("Particle ID " + surface + " is reserved for world rendering");
  const runtime = c.mode === "runtime";
  const files = runtime
    ? await bedrockRuntime(c, entities.map((entity) => entity.id), content, false, entities)
    : bedrock(c, rules!, "bedrock", scheduleRules);
  bedrockEntities(c, entities, files, "bedrock", particles);
  bedrockContent(c, content, files);
  if (content.dimensions?.length) await bedrockWorldgen(c, content.dimensions, files);
  for (const { dimension, templates } of content.landmarks ?? []) {
    for (const [name, data] of Object.entries(bakeTemplates(c.root, [{ variants: templates }]))) {
      files[`${c.id}_BP/structures/${c.id}/${dimension}/${name}.mcstructure`] = data;
    }
  }
  if (plan.worldgen) compileVanillaWorldgen(c, plan.worldgen, files);
  if (!runtime && (content.effects?.length || content.enchantments?.length)) {
    const bundle = await bedrockRuntime(c, [], content, true);
    const prefix = c.id + "_BP/scripts/";
    files[prefix + "status.js"] = String(bundle[prefix + "main.js"]).replace(
      "sourceMappingURL=main.js.map", "sourceMappingURL=status.js.map",
    );
    files[prefix + "status.js.map"] = bundle[prefix + "main.js.map"];
    files[prefix + "main.js"] += '\nimport "./status.js";\n';
  }
  return files;
}

/** The international and NetEase editions share the resource pack format. */
export async function compileBedrockPack(
  c: Config,
  target: "bedrock" | "netease",
  plan: PreparedContent,
  scheduleRules: boolean,
): Promise<CompiledArtifact> {
  const { content, entities, huds, particles, rules } = plan;
  let files: Files;
  if (target === "netease") {
    files = netease(c, rules!, huds, content);
    bedrockEntities(c, entities, files, target, particles);
    neteaseContent(c, content, files);
  } else {
    files = await compileAddon(c, plan, scheduleRules);
  }
  if (plan.spawning) addBedrockSpawning(files, target === "bedrock" ? c.id + "_BP/" : "behavior_pack/", c.id, plan.spawning);
  const prefix = target === "bedrock" ? c.id + "_RP" : "resource_pack";
  for (const fog of plan.fogs ?? []) files[`${prefix}/fogs/${fog.id}.json`] = bedrockFog(c.id, fog);
  bedrockHuds(c, huds, files, prefix);
  bedrockPlayerAnimations(c, content.playerAnimations ?? [], files, prefix);
  if (target === "bedrock") bedrockContainerScreens(c, content, files);
  else neteaseStorageResources(c, content, files);
  for (const definition of particles) {
    const path = `${prefix}/particles/rimeweave/${definition.id.replace(":", "/")}.particle.json`;
    files[path] = serializeBedrockParticle(definition);
  }
  if (target === "netease" && content.dimensions?.length)
    neteaseWorldgen(c.root, c.id, content.dimensions, files);
  return { files, extension: target === "bedrock" ? "mcaddon" : "zip" };
}

/** UI generators patch files from the merged resource pack. */
export function finishBedrockPack(
  c: Config,
  target: "bedrock" | "netease",
  plan: PreparedContent,
  files: Files,
) {
  bedrockBossBars(c.id, plan.entities, files, target === "bedrock" ? c.id + "_RP" : "resource_pack");
  if (target === "bedrock" && c.mode === "runtime" && plan.content.playerScale) patchPlayerScale(c, files);
  if (target === "bedrock") bedrockScreens(c, plan.screens, files, plan.content.choices);
  else neteaseScreens(c, plan.screens, files);
}
