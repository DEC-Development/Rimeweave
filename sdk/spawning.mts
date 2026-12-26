import type { EntityType, BlockType } from "./resource.mts";
import type { BiomeFilter } from "./worldgen.mts";

type Range = readonly [min: number, max: number];
type Difficulty = "peaceful" | "easy" | "normal" | "hard";

export interface SpawnRule {
  readonly biomes: BiomeFilter;
  readonly weight: number;
  readonly surface?: boolean;
  readonly underground?: boolean;
  readonly water?: boolean;
  readonly lava?: boolean;
  readonly light?: { readonly range: Range; readonly weatherAdjusted?: boolean };
  readonly difficulty?: readonly [min: Difficulty, max: Difficulty];
  readonly height?: Range;
  readonly distance?: Range;
  readonly density?: { readonly surface?: number; readonly underground?: number };
  readonly herd?: { readonly size: Range; readonly adults?: number };
  readonly variants?: readonly { readonly weight: number; readonly entity?: EntityType }[];
  readonly excludedFloor?: readonly BlockType[];
}

export interface SpawnDefinition {
  readonly entity: EntityType;
  readonly population: "monster" | "animal" | "aquatic" | "ambient";
  readonly rules: readonly SpawnRule[];
}

/** Declare natural spawning for an entity. */
export function defineSpawn(definition: SpawnDefinition): SpawnDefinition {
  return definition;
}
