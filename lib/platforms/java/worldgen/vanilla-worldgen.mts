import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { BiomeFilter, WorldgenDefinition } from "../../../../sdk/worldgen/vanilla.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { Config } from "../../../project/types.mts";
import { convertMcstructure } from "../structure-nbt.mts";
import { javaBiomeIds } from "./worldgen-biomes.mts";
import { javaFeatureSource } from "./worldgen-source.mts";

type Loader = "fabric" | "forge" | "neoforge";
const minecraft = (id: string) => "minecraft:" + id;
const uniformHeight = ([min, max]: readonly [number, number]) => ({
  type: minecraft("uniform"), min_inclusive: { absolute: min }, max_inclusive: { absolute: max },
});
const inSquare = { type: minecraft("in_square") };
const biomeCheck = { type: minecraft("biome") };
const heightmap = { type: minecraft("heightmap"), heightmap: "WORLD_SURFACE_WG" };
const heightRange = (height: readonly [number, number]) => ({ type: minecraft("height_range"), height: uniformHeight(height) });
function count(attempts: number) {
  if (!Number.isFinite(attempts) || attempts < 0 || attempts > 256) throw Error("Invalid Java feature count: " + attempts);
  const base = Math.floor(attempts);
  const extra = Math.round((attempts - base) * 1000000);
  return { type: minecraft("count"), count: extra === 0 ? base : extra === 1000000 ? base + 1 : {
    type: minecraft("weighted_list"), distribution: [{ data: base, weight: 1000000 - extra }, { data: base + 1, weight: extra }],
  } };
}

export function compileJavaWorldgen(c: Pick<Config, "id" | "root">, loader: Loader, input: WorldgenDefinition, files: Files): string | undefined {
  const { surfaceFeatures, undergroundFeatures, oreFeatures, structureFeatures, structureChoices, structureRules,
    structureStarts, structureSets, structureProcessors, templatePools } = input;
  const namespace = (id: string) => c.id + ":" + id;
  const qualify = (id: string) => id.includes(":") ? id : namespace(id);
  const block = (ref: string | { readonly id: string }) => {
    if (typeof ref !== "string") return qualify(ref.id);
    return ref === "minecraft:snow_layer" ? "minecraft:snow" : ref === "minecraft:grass" ? "minecraft:short_grass" : qualify(ref);
  };
  const state = (ref: Parameters<typeof block>[0]) => ({ Name: block(ref) });
  const output: Files = {};
  function pathId(id: string): string {
    if (!/^[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/.test(id) || id.split("/").some(p => p === "." || p === ".."))
      throw Error("Invalid Java worldgen resource path: " + id);
    return id;
  }
  function write(path: string, value: Files[string]) {
    const full = `data/${c.id}/${path}`;
    if (Object.hasOwn(output, full)) throw Error("Duplicate worldgen resource: " + full);
    output[full] = value;
  }
  const json = (folder: string, id: string, value: unknown) => write(`${folder}/${pathId(id)}.json`, JSON.stringify(value, null, 2));
  const templates = new Set<string>();
  function template(name: string) {
    const id = pathId(name);
    if (!templates.has(id)) {
      const asset = join(c.root, "assets", "structures", id + ".mcstructure");
      try {
        write(`structure/${id}.nbt`, convertMcstructure(readFileSync(asset), c.id));
      } catch (cause) {
        throw Error(`Cannot convert Java worldgen template assets/structures/${id}.mcstructure`, { cause });
      }
      templates.add(id);
    }
    return namespace(id);
  }
  const attachments: { tag: string; feature: string; step: string }[] = [];
  const custom = new Set<"rw_plant" | "rw_template">();
  function feature(id: string, step: string, predicate: BiomeFilter, type: string, config: unknown, placement: unknown[]) {
    const values = javaBiomeIds(predicate);
    const tag = "worldgen/" + id;
    const resource = namespace(id);
    json("worldgen/configured_feature", id, { type, config });
    json("worldgen/placed_feature", id, { feature: resource, placement: [...placement, biomeCheck] });
    json("tags/worldgen/biome", tag, { replace: false, values });
    if (loader === "fabric") attachments.push({ tag: namespace(tag), feature: resource, step });
    else json(`${loader}/biome_modifier`, id, { type: `${loader}:add_features`, biomes: "#" + namespace(tag), features: resource, step });
  }
  for (const surface of surfaceFeatures) {
    custom.add("rw_plant");
    feature(surface.id, "vegetal_decoration", surface.biomes, namespace("rw_plant"), {
      state: state(surface.block), ground: surface.ground.map(block), replace: surface.replace.map(block),
      chance: surface.chance, survival: surface.enforceSurvival ?? true, surface: !surface.atOriginHeight,
      ...(surface.scatter ? { scatter: { attempts: surface.scatter.attempts, chance: surface.scatter.chance,
        min: surface.scatter.horizontalRange[0], max: surface.scatter.horizontalRange[1] } } : {}),
    }, [count(surface.attempts), inSquare, ...(!surface.atOriginHeight || surface.scatter ? [heightmap] : [])]);
  }
  for (const ore of oreFeatures) {
    if (!Number.isInteger(ore.size) || ore.size < 1 || ore.size > 64) throw Error("Invalid Java ore size: " + ore.id);
    feature(ore.id, "underground_ores", ore.biomes, minecraft("ore"), {
      size: ore.size, discard_chance_on_air_exposure: 0,
      targets: ore.replaces.map(replace => ({ target: { predicate_type: minecraft("block_match"), block: block(replace) }, state: state(ore.block) })),
    }, [count(ore.attempts), inSquare, heightRange(ore.height)]);
  }
  for (const underground of undergroundFeatures) {
    custom.add("rw_plant");
    feature(underground.block.id, "underground_decoration", underground.biomes, namespace("rw_plant"), {
      state: state(underground.block), ground: underground.ground.map(block), replace: [minecraft("air"), minecraft("cave_air")],
      chance: 100, survival: true, search: 64, min_y: underground.height[0],
    }, [count(underground.attempts), inSquare, heightRange(underground.height)]);
  }
  function structureVariant(part: WorldgenDefinition["structureFeatures"][number]) {
    let path = part.template;
    if (!path.includes("/")) {
      const base = join(c.root, "assets", "structures");
      const filename = pathId(path) + ".mcstructure";
      if (existsSync(join(base, "mystructure", filename))) {
        if (existsSync(join(base, filename))) throw Error("Duplicate structure template: " + path);
        path = "mystructure/" + path;
      }
    }
    return { location: template(path), radius: part.radius, grounded: part.grounded };
  }
  const variants = new Map(structureFeatures.map(part => [part.template, structureVariant(part)]));
  const choices = new Map(structureChoices.map(choice => [choice.id, choice.features]));
  for (const rule of structureRules) {
    const targets = "template" in rule.target ? [rule.target] : choices.get(rule.target.id);
    if (!targets?.length) throw Error("Missing Java structure choices for " + rule.id);
    custom.add("rw_template");
    feature(rule.id, rule.kind === "underground" ? "underground_structures" : "surface_structures", rule.biomes, namespace("rw_template"), {
      templates: targets.map(part => variants.get(part.template) ?? structureVariant(part)),
      chance: rule.chance, ...(rule.kind === "underground" ? { ceiling_offset: rule.ceilingOffset } : {}),
    }, rule.kind === "surface" ? [heightmap] : [inSquare, heightRange(rule.height)]);
  }
  const processorIds = new Set(structureProcessors.map(processor => processor.id));
  const poolIds = new Set(templatePools.map(pool => pool.id));
  const startIds = new Set(structureStarts.map(start => start.id));
  const reference = (ids: Set<string>, id: string, type: string) => {
    if (!ids.has(id)) throw Error(`Missing Java ${type}: ${id}`);
    return namespace(id);
  };
  for (const processor of structureProcessors) json("worldgen/processor_list", processor.id, {
    processors: processor.groups.map(group => ({ processor_type: minecraft("rule"), rules: group.map(([from, to, chance]) => ({
      input_predicate: { predicate_type: minecraft("random_block_match"), block: block(from), probability: chance },
      location_predicate: { predicate_type: minecraft("always_true") }, output_state: state(to),
    })) })),
  });
  for (const pool of templatePools) json("worldgen/template_pool", pool.id, {
    fallback: pool.fallback ? reference(poolIds, pool.fallback.id, "template pool") : minecraft("empty"),
    elements: pool.elements.map(part => ({ weight: part.weight ?? 1, element: {
      element_type: minecraft("single_pool_element"), location: template(part.template),
      processors: part.processor ? reference(processorIds, part.processor.id, "processor") : minecraft("empty"),
      projection: part.followTerrain ? "terrain_matching" : "rigid",
    } })),
  });
  for (const start of structureStarts) {
    const tag = "worldgen/structure/" + start.id;
    json("tags/worldgen/biome", tag, { replace: false, values: javaBiomeIds(start.biomes) });
    json("worldgen/structure", start.id, {
      type: minecraft("jigsaw"), biomes: "#" + namespace(tag), spawn_overrides: {},
      step: start.phase === "terrain" ? "raw_generation" : start.phase === "underground" ? "underground_structures" : "surface_structures",
      terrain_adaptation: start.terrain === "blend" ? "beard_thin" : start.terrain ?? "none",
      start_pool: reference(poolIds, start.pool.id, "template pool"), size: start.depth,
      start_height: typeof start.height === "number" ? { absolute: start.height } : uniformHeight(start.height),
      ...(start.surface ? { project_start_to_heightmap: "WORLD_SURFACE_WG" } : {}),
      ...(start.padding ? { dimension_padding: { bottom: start.padding[0], top: start.padding[1] } } : {}),
      max_distance_from_center: start.maxDistance ?? 80, use_expansion_hack: false,
    });
  }
  for (const set of structureSets) json("worldgen/structure_set", set.id, {
    placement: { type: minecraft("random_spread"), salt: set.salt, separation: set.separation, spacing: set.spacing, spread_type: "linear" },
    structures: [{ structure: reference(startIds, set.id, "structure start"), weight: 1 }],
  });
  const used = new Set(Object.keys(files).map(path => path.toLowerCase()));
  for (const path of Object.keys(output)) if (used.has(path.toLowerCase())) throw Error("Duplicate resource: " + path);
  Object.assign(files, output);
  return custom.size || attachments.length ? javaFeatureSource(c.id, loader, custom, attachments) : undefined;
}
