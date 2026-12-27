import { biomeFilters } from "./worldgen/biome-filter.mts";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { WorldgenDefinition } from "../../../sdk/worldgen/vanilla.mts";
import type { Files } from "../../build/artifacts.mts";
import type { Config } from "../../project/types.mts";
import { compareVersions } from "../../project/versions.mts";
import { bedrockVersion } from "./version.mts";

const blockId = (namespace: string, block: string | { readonly id: string }) =>
  typeof block === "string" ? block : namespace + block.id;
function placementBlock(namespace: string, block: string | { readonly id: string }) {
  if (block === "minecraft:grass_block") return "minecraft:grass";
  if (block === "minecraft:snow_block") return "minecraft:snow";
  if (block === "minecraft:snow") return "minecraft:snow_layer";
  return blockId(namespace, block);
}
/** 从项目地物声明生成基岩原生地物和分布规则。 */
export function addBedrockSurfaceFeatures(output: Files, prefix: string, namespace: string, { surfaceFeatures }: WorldgenDefinition) {
  const ids = new Set();
  for (const feature of surfaceFeatures) {
    const { id, block, scatter, attempts, chance, replace, ground } = feature;
    if (!/^[a-z][a-z0-9_]*$/.test(id) || ids.has(id) || !Number.isInteger(attempts) || attempts < 1 ||
        !Number.isFinite(chance) || chance < 0 || chance > 100 || !replace.length || !ground.length)
      throw Error("无效的主世界地物：" + id);
    ids.add(id);
    const idFeature = id + "_feature";
    const featureDoc = { format_version: "1.13.0", "minecraft:single_block_feature": {
      description: { identifier: namespace + idFeature }, places_block: blockId(namespace, block),
      enforce_survivability_rules: feature.enforceSurvival ?? true, enforce_placement_rules: true,
      may_replace: replace.map(b => placementBlock(namespace, b)),
      may_attach_to: { bottom: ground.map(b => placementBlock(namespace, b)) },
    } };
    const height = "query.heightmap(variable.worldx, variable.worldz)";
    const ruleDoc = { format_version: "1.13.0", "minecraft:feature_rules": {
      description: { identifier: namespace + idFeature + "_rule", places_feature: namespace + (scatter ? "scatter_" : "") + idFeature },
      conditions: { placement_pass: "surface_pass", "minecraft:biome_filter": biomeFilters(feature.biomes) },
      distribution: { iterations: attempts, scatter_chance: chance, x: 0,
        y: feature.atOriginHeight ? 0 : { distribution: "uniform", extent: [height, height + " + 1"] }, z: 0 },
    } };
    output[prefix + "features/" + idFeature + ".json"] = JSON.stringify(featureDoc, null, 2);
    output[prefix + "feature_rules/" + idFeature + "_rule.json"] = JSON.stringify(ruleDoc, null, 2);
    if (!scatter) continue;
    const scatterId = "scatter_" + idFeature;
    const horizontal = { distribution: "uniform", extent: scatter.horizontalRange };
  output[prefix + "features/" + scatterId + ".json"] = JSON.stringify({
    format_version: "1.13.0", "minecraft:scatter_feature": {
      description: { identifier: namespace + scatterId }, places_feature: namespace + idFeature,
      iterations: scatter.attempts, scatter_chance: scatter.chance,
      x: horizontal, y: { distribution: "uniform", extent: [height, height + " + 1"] }, z: horizontal,
    },
  }, null, 2);
  }
}

/** 生成矿脉与其独立的高度、群系和次数规则。 */
export function addBedrockOres(output: Files, prefix: string, namespace: string, { oreFeatures }: WorldgenDefinition) {
  for (const ore of oreFeatures) {
    if (!/^[a-z][a-z0-9_]*$/.test(ore.id) || !Number.isInteger(ore.size) || ore.size < 1 ||
        !Number.isFinite(ore.attempts) || ore.attempts <= 0 || ore.height[0] > ore.height[1] || !ore.replaces.length)
      throw Error("无效的矿脉生成声明：" + ore.id);
    const id = ore.id + "_feature";
    const ruleId = id + "_rule";
    const uniform = (extent: readonly [number, number]) => ({ distribution: "uniform", extent });
    output[prefix + "features/" + id + ".json"] = JSON.stringify({
      format_version: "1.16.0", "minecraft:ore_feature": {
        description: { identifier: namespace + id }, count: ore.size,
        replace_rules: [{ places_block: blockId(namespace, ore.block), may_replace: ore.replaces.map(b => placementBlock(namespace, b)) }],
      },
    }, null, 2);
    output[prefix + "feature_rules/" + ruleId + ".json"] = JSON.stringify({
      format_version: "1.16.0", "minecraft:feature_rules": {
        description: { identifier: namespace + ruleId, places_feature: namespace + id },
        conditions: { placement_pass: "underground_pass", "minecraft:biome_filter": biomeFilters(ore.biomes) },
        distribution: { iterations: ore.attempts, coordinate_eval_order: "zyx", x: uniform([0, 16]),
          y: uniform(ore.height), z: uniform([0, 16]) },
      },
    }, null, 2);
  }
}

/** 输出结构片段及等权结构池。 */
export function addBedrockStructureFeatures(output: Files, prefix: string, namespace: string, { structureFeatures, structureChoices, structureRules }: WorldgenDefinition) {
  for (const feature of structureFeatures) {
    if (!/^(?:[a-z0-9_]+\/)*[a-z0-9_]+$/.test(feature.template) || !Number.isInteger(feature.radius) || feature.radius < 0)
      throw Error("无效的结构地物：" + feature.template);
    const id = feature.template + "_mcstructure";
    output[prefix + "features/" + id + ".json"] = JSON.stringify({
      format_version: "1.13.0", "minecraft:structure_template_feature": {
        description: { identifier: namespace + id }, structure_name: feature.template.includes("/") ? feature.template.replace("/", ":") : "mystructure:" + feature.template,
        adjustment_radius: feature.radius, facing_direction: "random",
        constraints: feature.grounded ? { grounded: {} } : {},
      },
    }, null, 2);
  }
  for (const choice of structureChoices)
    output[prefix + "features/" + choice.id + ".json"] = JSON.stringify({
      format_version: "1.13.0", "minecraft:weighted_random_feature": {
        description: { identifier: namespace + choice.id },
        features: choice.features.map(feature => [namespace + feature.template + "_mcstructure", 1]),
      },
    }, null, 2);
  for (const rule of structureRules) {
    const isFixed = rule.kind === "fixed", isSurface = rule.kind === "surface";
    const target = "template" in rule.target ? rule.target.template + "_mcstructure" : rule.target.id;
    const biomeFilter = biomeFilters(rule.biomes);
    const horizontal = isSurface ? 0 : { distribution: "uniform", extent: [0, 16] };
    const y = isSurface ? "query.heightmap(variable.worldx, variable.worldz) + 1"
      : isFixed ? { distribution: "uniform", extent: rule.height }
      : `variable.random = (Math.random(${rule.height[0]}, ${rule.height[1]})); return variable.random > (query.above_top_solid(variable.worldx, variable.worldz) - ${rule.ceilingOffset}) ? -999 : variable.random;`;
    output[prefix + "feature_rules/" + rule.id + "_feature_rule.json"] = JSON.stringify({
      format_version: "1.13.0", "minecraft:feature_rules": {
        description: { identifier: namespace + rule.id + "_feature_rule", places_feature: namespace + target },
        conditions: { placement_pass: "surface_pass", "minecraft:biome_filter": biomeFilter },
        distribution: { iterations: 1, scatter_chance: rule.chance, x: horizontal, y, z: horizontal },
      },
    }, null, 2);
  }
}

export function addBedrockUndergroundFeatures(output: Files, prefix: string, namespace: string, { undergroundFeatures }: WorldgenDefinition) {
  for (const plant of undergroundFeatures) {
    const id = plant.block.id + "_feature";
    output[prefix + "features/" + id + ".json"] = JSON.stringify({
      format_version: "1.13.0", "minecraft:multiface_feature": {
        description: { identifier: namespace + id }, places_block: namespace + plant.block.id, search_range: 64,
        can_place_on_floor: true, can_place_on_ceiling: false, can_place_on_wall: false,
        chance_of_spreading: 0.2, can_place_on: plant.ground.map(b => placementBlock(namespace, b)),
      },
    }, null, 2);
    const filter = biomeFilters(plant.biomes);
    const uniform = (extent: readonly [number, number]) => ({ distribution: "uniform", extent });
    output[prefix + "feature_rules/" + id + "_rule.json"] = JSON.stringify({
      format_version: "1.16.0", "minecraft:feature_rules": {
        description: { identifier: namespace + id + "_rule", places_feature: namespace + id },
        conditions: { placement_pass: "underground_pass", "minecraft:biome_filter": filter },
        distribution: { iterations: plant.attempts, scatter_chance: 100, coordinate_eval_order: "zyx",
          x: uniform([0, 16]), y: uniform(plant.height), z: uniform([0, 16]) },
      },
    }, null, 2);
  }
}

/** 结构处理器按原有处理组顺序应用，不合并独立概率。 */
export function addBedrockProcessors(output: Files, prefix: string, namespace: string, { structureProcessors }: WorldgenDefinition) {
  for (const processor of structureProcessors) {
    const groups = processor.groups.map(group => ({
      processor_type: "minecraft:rule", rules: group.map(([input, result, chance]) => {
        if (!Number.isFinite(chance) || chance < 0 || chance > 1) throw Error("无效的结构处理概率");
        return { input_predicate: { predicate_type: "minecraft:random_block_match", block: blockId(namespace, input), probability: chance },
          output_state: { name: blockId(namespace, result) } };
      }),
    }));
    output[prefix + "worldgen/processors/" + processor.id + ".json"] = JSON.stringify({
      format_version: "1.21.94", "minecraft:processor_list": {
        description: { identifier: namespace + processor.id }, processors: groups,
      },
    }, null, 2);
  }
}

export function addBedrockStructureSets(output: Files, prefix: string, namespace: string, { structureSets }: WorldgenDefinition) {
  const seen = new Set();
  for (const set of structureSets) {
    if (!/^[a-z][a-z0-9_]*$/.test(set.id) || seen.has(set.id) || !Number.isInteger(set.salt) ||
        !Number.isInteger(set.separation) || !Number.isInteger(set.spacing) || set.separation < 0 || set.separation >= set.spacing)
      throw Error("无效的结构集：" + set.id);
    seen.add(set.id);
    const id = set.id + "_set";
    output[prefix + "worldgen/structure_sets/" + id + ".json"] = JSON.stringify({
      format_version: "1.21.94", "minecraft:structure_set": {
        description: { identifier: namespace + id },
        placement: { type: "minecraft:random_spread", salt: set.salt, separation: set.separation,
          spacing: set.spacing, spread_type: "linear" },
        structures: [{ structure: namespace + set.id, weight: 1 }],
      },
    }, null, 2);
  }
}

/** 池内顺序与权重影响抽签，不能排序或合并。 */
export function addBedrockTemplatePools(output: Files, prefix: string, namespace: string, { templatePools }: WorldgenDefinition) {
  const seen = new Set();
  for (const pool of templatePools) {
    if (!/^[a-z0-9_/]+$/.test(pool.id) || pool.id.split("/").includes("..") || seen.has(pool.id) || !pool.elements.length)
      throw Error("无效的结构模板池：" + pool.id);
    seen.add(pool.id);
    const elements = pool.elements.map(part => {
      if (!/^[a-z0-9_/]+$/.test(part.template) || part.template.split("/").includes("..") ||
          !Number.isInteger(part.weight ?? 1) || (part.weight ?? 1) < 1)
        throw Error("无效的结构模板池条目：" + pool.id);
      return { element: { element_type: "minecraft:single_pool_element", location: part.template,
        processors: namespace + (part.processor?.id ?? "empty"), projection: part.followTerrain ? "terrain_matching" : "rigid" }, weight: part.weight ?? 1 };
    });
    output[prefix + "worldgen/template_pools/" + pool.id + ".json"] = JSON.stringify({
      format_version: "1.21.94", "minecraft:template_pool": {
        description: { identifier: namespace + pool.id }, ...(pool.fallback ? { fallback: namespace + pool.fallback.id } : {}), elements,
      },
    }, null, 2);
  }
}

export function addBedrockStructureStarts(output: Files, prefix: string, namespace: string, { structureStarts }: WorldgenDefinition) {
  for (const start of structureStarts) {
    if (!/^[a-z][a-z0-9_]*$/.test(start.id) || !Number.isInteger(start.depth) || start.depth < 0 ||
        !start.pool?.id) throw Error("无效的结构入口：" + start.id);
    const height = typeof start.height === "number"
      ? { type: "constant", value: { absolute: start.height } }
      : { type: "uniform", min: { absolute: start.height[0] }, max: { absolute: start.height[1] } };
    output[prefix + "worldgen/structures/" + start.id + ".json"] = JSON.stringify({
      format_version: "1.21.94", "minecraft:jigsaw": {
        description: { identifier: namespace + start.id }, biome_filters: biomeFilters(start.biomes),
        step: start.phase === "terrain" ? "raw_generation" : start.phase === "underground" ? "underground_structures" : "surface_structures",
        ...(start.terrain ? { terrain_adaptation: start.terrain === "blend" ? "beard_thin" : start.terrain } : {}),
        start_pool: namespace + start.pool.id, max_depth: start.depth, start_height: height,
        ...(start.surface ? { heightmap_projection: "world_surface" } : {}),
        ...(start.padding ? { dimension_padding: { bottom: start.padding[0], top: start.padding[1] } } : {}),
        ...(start.maxDistance !== undefined ? { max_distance_from_center: start.maxDistance } : {}),
      },
    }, null, 2);
  }
}

export function addBedrockWorldgen(files: Files, prefix: string, id: string, root: string, data: WorldgenDefinition) {
  const namespace = id + ":";
  const worldgen: Files = {};
  addBedrockSurfaceFeatures(worldgen, prefix, namespace, data);
  addBedrockOres(worldgen, prefix, namespace, data);
  addBedrockStructureFeatures(worldgen, prefix, namespace, data);
  addBedrockUndergroundFeatures(worldgen, prefix, namespace, data);
  addBedrockProcessors(worldgen, prefix, namespace, data);
  addBedrockStructureSets(worldgen, prefix, namespace, data);
  addBedrockTemplatePools(worldgen, prefix, namespace, data);
  addBedrockStructureStarts(worldgen, prefix, namespace, data);
  addBedrockStructures(worldgen, prefix, root, data);

  const used = new Set(Object.keys(files).map(path => path.toLowerCase()));
  for (const path of Object.keys(worldgen)) {
    const key = path.toLowerCase();
    if (used.has(key)) throw Error("Duplicate resource: " + path);
    used.add(key);
  }
  Object.assign(files, worldgen);
}

export function addBedrockStructures(
  output: Files, prefix: string, root: string,
  { structureFeatures, templatePools }: WorldgenDefinition,
) {
  const base = join(root, "assets", "structures");
  const templates = new Set<string>();
  for (const { template } of structureFeatures) {
    if (!/^(?:[a-z0-9_]+\/)*[a-z0-9_]+$/.test(template)) throw Error("无效的结构模板路径：" + template);
    const name = template + ".mcstructure";
    if (template.includes("/")) {
      templates.add(name);
      continue;
    }
    // Bedrock gives templates at the structures root the mystructure namespace.
    const namespaced = "mystructure/" + name;
    const atRoot = existsSync(join(base, name));
    const inNamespace = existsSync(join(base, namespaced));
    if (atRoot && inNamespace) throw Error("Duplicate structure template: mystructure:" + template);
    templates.add(inNamespace ? namespaced : name);
  }
  for (const pool of templatePools) {
    for (const { template } of pool.elements) {
      if (!/^(?:[a-z0-9_]+\/)*[a-z0-9_]+$/.test(template))
        throw Error("无效的结构模板路径：" + template);
      templates.add(template + ".mcstructure");
    }
  }
  // Templates can also be placed by commands, outside of generation rules.
  if (existsSync(base)) {
    for (const path of readdirSync(base, { recursive: true, encoding: "utf8" })) {
      if (path.endsWith(".mcstructure")) templates.add(path.replaceAll("\\", "/"));
    }
  }
  for (const name of templates) {
    output[prefix + "structures/" + name] = readFileSync(join(base, name));
  }
}

export function compileVanillaWorldgen(c: Config, data: WorldgenDefinition, files: Files) {
  if (data.structureStarts.length && compareVersions(bedrockVersion(c), "1.21.94") < 0)
    throw Error("Native Bedrock structures require Bedrock 1.21.94 or newer");
  addBedrockWorldgen(files, c.id + "_BP/", c.id, c.root, data);
}
