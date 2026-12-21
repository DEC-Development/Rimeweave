import { defineMod } from "@dec-development/rimeweave";
import {
  defineDimension,
  terrain,
  biome,
  ore,
  scatter,
  grove,
  landmark,
  portal,
} from "@dec-development/rimeweave/worldgen";
import {
  beacon,
  broken,
  arch,
  spruce,
  fir,
  sapling,
  fallen,
  bush,
  spire,
  outcrop,
} from "./structures.mts";

import { village, outpost, lodge } from "./village.mts";
const coast = {
  beach: "minecraft:gravel",
  cliff: "minecraft:stone",
  ice: "minecraft:ice",
} as const;
export const winter = defineDimension(
  "winter",
  terrain({
    sea: 57,
    relief: 1.1,
    scale: 6,
    warp: 19,
    caves: 0.055,
    defaultBiome: "minecraft:snowy_plains",
    writesPerTick: 18,
  }),
  biome("summit", "minecraft:packed_ice", {
    ...coast,
    elevation: 1,
    temperature: -0.6,
    soil: "minecraft:stone",
  }),
  biome("tundra", "minecraft:snow", { ...coast, temperature: -0.35 }),
  biome("grove", "minecraft:moss_block", { ...coast, moisture: 0.45, temperature: 0.2 }),
  biome("glacier", "minecraft:blue_ice", {
    ...coast,
    moisture: -0.6,
    temperature: -0.4,
    soil: "minecraft:packed_ice",
  }),
  biome("heath", "minecraft:podzol", { ...coast, temperature: 0.5, moisture: -0.35 }),
  biome("fjord", "minecraft:gravel", { elevation: -0.55, beach: "minecraft:sand" }),
  biome("frozen_sea", "minecraft:packed_ice", { ...coast, elevation: -0.7, temperature: -0.38 }),
  landmark(
    "villages",
    {
      spacing: 320,
      blend: 10,
      startingSite: true,
      maxSlope: 14,
      residents: [
        { typeId: "minecraft:villager", at: [-4, 1, -4] },
        { typeId: "minecraft:villager", at: [4, 1, -4] },
        { typeId: "minecraft:villager", at: [-4, 1, 4] },
        { typeId: "minecraft:villager", at: [4, 1, 4] },
        { typeId: "minecraft:iron_golem", at: [0, 1, 5] },
        { typeId: "minecraft:sheep", at: [5, 1, 0] },
        { typeId: "minecraft:sheep", at: [5, 1, 2] },
      ],
    },
    village,
    outpost,
  ),
  landmark("towers", { spacing: 240, blend: 15 }, beacon, broken),
  landmark("lodges", { spacing: 144, blend: 9, chance: 0.7 }, lodge),
  landmark("ruins", { spacing: 128, blend: 8, chance: 0.55 }, arch),
  grove("pines", { attempts: 18, biomes: ["grove", "heath"], maxSlope: 3 }, spruce, fir, sapling),
  grove("timberline", { attempts: 5, biomes: ["tundra", "summit"], chance: 0.55 }, spruce, sapling),
  grove(
    "undergrowth",
    { attempts: 6, biomes: ["grove", "heath", "tundra"], chance: 0.55, maxSlope: 1 },
    fallen,
    bush,
  ),
  grove(
    "ice_spikes",
    { attempts: 6, biomes: ["glacier", "summit", "tundra"], chance: 0.45 },
    spire,
    outcrop,
  ),
  ore("minecraft:coal_ore", { attempts: 7, minY: 9, maxY: 90, size: 14 }),
  ore("minecraft:iron_ore", { attempts: 5, minY: 6, maxY: 45, size: 9 }),
  ore("minecraft:diamond_ore", { attempts: 1, minY: 4, maxY: 13, size: 4 }),
  scatter("minecraft:packed_ice", { attempts: 2, size: 3, biomes: ["summit", "tundra"] }),
  scatter("minecraft:mossy_cobblestone", { attempts: 1, size: 2, biomes: ["heath"] }),
  scatter("minecraft:snow_layer", {
    attempts: 16,
    size: 7,
    biomes: ["tundra", "summit", "glacier", "frozen_sea"],
  }),
  scatter("minecraft:moss_carpet", { attempts: 10, size: 6, biomes: ["grove", "heath"] }),
  scatter("minecraft:fern", { attempts: 11, size: 3, biomes: ["grove", "heath"], minY: 60 }),
  scatter("minecraft:poppy", { attempts: 3, size: 3, biomes: ["grove"], minY: 60 }),
  scatter("minecraft:dandelion", { attempts: 3, size: 2, biomes: ["heath", "grove"], minY: 60 }),
  scatter("minecraft:andesite", {
    attempts: 4,
    size: 3,
    biomes: ["fjord", "frozen_sea", "glacier"],
  }),
  portal("minecraft:obsidian", "minecraft:amethyst_shard", { command: "rw:go" }),
);
export default defineMod(({ firstSeen }) => {
  firstSeen((player) =>
    player.message("输入 /rw:go 往返冬境。从入口往东南走，雪松村在 X 56，Z 56。"),
  );
});
