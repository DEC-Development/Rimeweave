import type { BiomeFilter } from "../../../../sdk/worldgen/vanilla.mts";
import { parseBiomePredicate, type BiomeCondition } from "../../../compiler/biome-predicate.mts";

// Java 1.21.1 vanilla biome IDs grouped by the properties used by the shared predicates.
const groups: Record<string, string> = {
  plains: "plains sunflower_plains snowy_plains ice_spikes",
  forest: "forest flower_forest birch_forest old_growth_birch_forest dark_forest taiga snowy_taiga old_growth_pine_taiga old_growth_spruce_taiga jungle sparse_jungle bamboo_jungle wooded_badlands grove cherry_grove",
  flowerForest: "flower_forest",
  darkOak: "dark_forest",
  taiga: "taiga snowy_taiga old_growth_pine_taiga old_growth_spruce_taiga",
  jungle: "jungle sparse_jungle bamboo_jungle",
  swamp: "swamp mangrove_swamp",
  mangroveSwamp: "mangrove_swamp",
  desert: "desert",
  mesa: "badlands eroded_badlands wooded_badlands",
  savanna: "savanna savanna_plateau windswept_savanna",
  cherryGrove: "cherry_grove",
  mountain: "meadow grove snowy_slopes frozen_peaks jagged_peaks stony_peaks cherry_grove windswept_hills windswept_gravelly_hills windswept_forest windswept_savanna",
  extremeHills: "windswept_hills windswept_gravelly_hills windswept_forest",
  hills: "windswept_hills windswept_gravelly_hills windswept_forest windswept_savanna",
  beach: "beach snowy_beach stony_shore",
  river: "river frozen_river",
  lakes: "",
  ocean: "ocean deep_ocean cold_ocean deep_cold_ocean frozen_ocean deep_frozen_ocean lukewarm_ocean deep_lukewarm_ocean warm_ocean",
  frozen: "snowy_plains ice_spikes snowy_taiga snowy_beach frozen_river frozen_ocean deep_frozen_ocean grove snowy_slopes frozen_peaks jagged_peaks",
  ice: "ice_spikes frozen_ocean deep_frozen_ocean frozen_peaks frozen_river",
  cold: "taiga old_growth_pine_taiga old_growth_spruce_taiga cold_ocean deep_cold_ocean windswept_hills windswept_gravelly_hills windswept_forest stony_shore",
  warm: "desert savanna savanna_plateau windswept_savanna badlands wooded_badlands eroded_badlands jungle sparse_jungle bamboo_jungle warm_ocean lukewarm_ocean deep_lukewarm_ocean mangrove_swamp stony_peaks",
  deepDark: "deep_dark",
  mushroomIsland: "mushroom_fields",
  warpedForest: "warped_forest",
  spawnEndermen: "nether_wastes soul_sand_valley crimson_forest",
  soulSandValley: "soul_sand_valley",
  lushCaves: "lush_caves",
  nether: "nether_wastes basalt_deltas crimson_forest warped_forest soul_sand_valley",
  netherWastes: "nether_wastes",
  basaltDeltas: "basalt_deltas",
  crimsonForest: "crimson_forest",
  soulsandValley: "soul_sand_valley",
  end: "the_end end_highlands end_midlands small_end_islands end_barrens",
};
const ids = (group: string) => group ? group.split(" ") : [];
groups.hill = groups.hills;
groups.cold += " " + groups.frozen;
groups.overworld = [...new Set([
  ...Object.entries(groups).filter(([tag]) => !["warpedForest", "spawnEndermen", "soulSandValley", "nether", "netherWastes", "basaltDeltas", "crimsonForest", "soulsandValley", "end"].includes(tag)).flatMap(([, group]) => ids(group)),
  "dripstone_caves", "deep_dark", "mushroom_fields",
])].join(" ");
groups.monster = ids(groups.overworld).filter(id => !["mushroom_fields", "deep_dark"].includes(id)).join(" ");
groups.animal = ids(groups.overworld).filter(id => ![...ids(groups.ocean), ...ids(groups.river), "deep_dark", "lush_caves", "dripstone_caves"].includes(id)).join(" ");
const tags = new Map(Object.entries(groups).map(([tag, group]) => [tag, new Set(ids(group))]));
const biomes = [...new Set([...ids(groups.overworld), ...ids(groups.nether), ...ids(groups.end)])].sort();

export function javaBiomeIds(predicate: BiomeFilter): string[] {
  const condition = parseBiomePredicate(predicate);
  function matches(filter: BiomeCondition, biome: string): boolean {
    if ("all" in filter) return filter.all.every(part => matches(part, biome));
    if ("any" in filter) return filter.any.some(part => matches(part, biome));
    const members = tags.get(filter.property);
    if (!members) throw Error("Unknown Java biome property: " + filter.property);
    return members.has(biome) !== filter.negate;
  }
  return biomes.filter(biome => matches(condition, biome)).map(biome => "minecraft:" + biome);
}
