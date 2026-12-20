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
import { beacon, broken, arch, spruce, sapling, spire, outcrop } from "./structures.mts";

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
  landmark("towers", { spacing: 128, blend: 12 }, beacon, broken),
  landmark("ruins", { spacing: 80, blend: 6, chance: 0.55 }, arch),
  grove("pines", { attempts: 12, biomes: ["grove", "heath"], maxSlope: 2 }, spruce, sapling),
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
  portal("minecraft:obsidian", "minecraft:amethyst_shard", { command: "rw:go" }),
);
export default defineMod(({ firstSeen }) => {
  firstSeen((player) =>
    player.message("基岩版输入 /rw:go 往返冬境。也可以手持紫水晶碎片站进 4×5 完整黑曜石门框。"),
  );
});
