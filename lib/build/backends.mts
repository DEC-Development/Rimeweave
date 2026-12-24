import { prepareContent } from "../compiler/prepare.mts";
import { screenTextures } from "../compiler/ui/screen.mts";
import { compileBedrockPack, finishBedrockPack } from "../platforms/bedrock/compile.mts";
import { bedrockReleases } from "../platforms/bedrock/version.mts";
import { compileJava } from "../platforms/java/compile.mts";
import { java1211 } from "../platforms/java/versions/1.21.1.mts";
import { leviArtifact } from "../platforms/levilamina/pack.mts";
import { lootResources } from "../platforms/loot.mts";
import { placementResources } from "../platforms/placement.mts";
import { recipeResources } from "../platforms/recipes.mts";
import { isJavaTarget } from "../project/config.mts";
import type { CompileContext, CompilerBackend, CompiledArtifact, Target } from "./backend.mts";
import { resources } from "./resources.mts";

// The first release is the default and determines the stable backend ID.
const releases: Record<Target, readonly string[]> = {
  fabric: [java1211.minecraft],
  neoforge: [java1211.minecraft],
  forge: [java1211.minecraft],
  bedrock: bedrockReleases,
  netease: ["1.19.50"],
  levilamina: ["1.21.120"],
};
export const builtinBackends: readonly CompilerBackend[] = (Object.keys(releases) as Target[]).map(
  (target) => ({
    apiVersion: 1,
    id: target + "-" + releases[target][0],
    target,
    versions: releases[target],
    defaultVersion: releases[target][0],
    compile: compileBuiltin,
  }),
);

async function compileBuiltin(context: CompileContext, scheduleRules = true): Promise<CompiledArtifact> {
  const { target, minecraft, declarations, rules } = context;
  if (!releases[target].includes(minecraft))
    throw Error("Built-in backend does not implement " + target + " " + minecraft);
  const c = { ...context.config, resolvedMinecraft: minecraft };
  if (target === "levilamina") {
    return leviArtifact(c, declarations, rules, (config, declarations, rules) =>
      compileBuiltin({ ...context, config, target: "bedrock", declarations, rules }, false),
    );
  }
  if (target === "netease" && c.mode === "runtime")
    throw Error("Runtime not yet available for: netease");

  const plan = await prepareContent(c, declarations, rules);
  const artifact = isJavaTarget(target)
    ? await compileJava(c, target, plan)
    : await compileBedrockPack(c, target, plan, scheduleRules);
  const { files } = artifact;
  const { content, entities, screens } = plan;
  recipeResources(c, content, target, files);
  lootResources(c, target, declarations.lootTables, content, entities, files);
  const textureRoot = isJavaTarget(target) ? "assets/" + c.id : target === "bedrock" ? c.id + "_RP" : "resource_pack";
  for (const [path, pixels] of screenTextures(screens)) files[textureRoot + "/" + path] = pixels;
  placementResources(c, files, new Set(content.blocks.map((b) => c.id + ":" + b.id)));
  resources(c, target, files);
  if (!isJavaTarget(target)) finishBedrockPack(c, target, plan, files);
  return artifact;
}
