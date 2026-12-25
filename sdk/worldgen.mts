import { rotate } from "./worldgen/terrain.mts";
import type { WorldgenDefinition } from "./worldgen/vanilla.mts";

/** Static world declarations. All coordinates in templates are inclusive, relative to the bottom centre. */
export type BlockId = `${string}:${string}`;
export type Point = readonly [x: number, y: number, z: number];
export interface Terrain {
  readonly kind: "terrain";
  readonly sea: number;
  readonly relief: number;
  readonly scale: number;
  readonly rock: BlockId;
  readonly liquid: BlockId;
  readonly warp: number;
  readonly caves: number;
  readonly radius: number;
  readonly writesPerTick: number;
  readonly defaultBiome: BlockId;
  readonly seed?: string;
  readonly neteaseId?: number;
}
export function terrain(options: Partial<Omit<Terrain, "kind">> = {}): Terrain {
  return {
    sea: 57,
    relief: 1,
    scale: 1,
    rock: "minecraft:stone",
    liquid: "minecraft:water",
    warp: 0,
    caves: 0,
    radius: 4,
    writesPerTick: 8,
    defaultBiome: "minecraft:plains",
    ...options,
    kind: "terrain",
  };
}
export interface Biome {
  readonly kind: "biome";
  readonly id: string;
  readonly surface: BlockId;
  readonly soil: BlockId;
  readonly ice?: BlockId;
  readonly beach?: BlockId;
  readonly cliff?: BlockId;
  readonly temperature: number;
  readonly moisture: number;
  readonly elevation: number;
}
export function biome(
  id: string,
  surface: BlockId,
  climate: Partial<
    Pick<Biome, "temperature" | "moisture" | "elevation" | "soil" | "ice" | "beach" | "cliff">
  > = {},
): Biome {
  return {
    temperature: 0,
    moisture: 0,
    elevation: 0,
    soil: "minecraft:dirt",
    ...climate,
    id,
    surface,
    kind: "biome",
  };
}
export interface Box {
  readonly block: BlockId;
  readonly from: Point;
  readonly to: Point;
}
export function box(block: BlockId, from: Point, to: Point = from): Box {
  return { block, from, to };
}
export interface Template {
  readonly name: string;
  readonly boxes: readonly Box[];
}
export function template(name: string, ...boxes: Box[]): Template {
  return { name, boxes };
}
/** Compose a reusable section in local coordinates before slicing the full structure. */
export function stamp(section: Template, offset: Point, turns: 0 | 1 | 2 | 3 = 0): Box[] {
  const shift = ([x, y, z]: Point): Point => [x + offset[0], y + offset[1], z + offset[2]];
  return section.boxes.map((b) => {
    const part = rotate(b, turns);
    return box(part.block, shift(part.from), shift(part.to));
  });
}
export interface Resident {
  readonly typeId: BlockId;
  readonly at: Point;
}
export interface Landmark {
  /** Guaranteed first site at a chunk centre in the positive origin region. */
  readonly startingSite?: boolean;
  /** Initial mobs in the central chunk on Bedrock. */
  readonly residents?: readonly Resident[];
  readonly kind: "landmark";
  readonly id: string;
  readonly spacing: number;
  readonly blend: number;
  readonly chance: number;
  readonly maxSlope: number;
  readonly biomes: readonly string[];
  readonly variants: readonly Template[];
}
export function landmark(
  id: string,
  options: Partial<
    Pick<
      Landmark,
      "startingSite" | "residents" | "spacing" | "blend" | "chance" | "maxSlope" | "biomes"
    >
  >,
  ...variants: Template[]
): Landmark {
  return {
    spacing: 128,
    blend: 10,
    chance: 1,
    maxSlope: 16,
    biomes: [],
    ...options,
    id,
    variants,
    kind: "landmark",
  };
}
export interface Grove {
  readonly kind: "grove";
  readonly id: string;
  readonly attempts: number;
  readonly maxSlope: number;
  readonly biomes: readonly string[];
  readonly chance: number;
  readonly variants: readonly Template[];
}
/** Cluster small templates around a coherent moisture field, with per-chunk attempts. */
export function grove(
  id: string,
  options: Partial<Pick<Grove, "attempts" | "maxSlope" | "biomes" | "chance">>,
  ...variants: Template[]
): Grove {
  return {
    attempts: 5,
    maxSlope: 2,
    chance: 0.8,
    biomes: [],
    ...options,
    id,
    variants,
    kind: "grove",
  };
}
export interface Feature {
  readonly kind: "scatter" | "ore";
  readonly block: BlockId;
  readonly attempts: number;
  readonly minY: number;
  readonly maxY: number;
  readonly size: number;
  readonly biomes: readonly string[];
}
type Distribution = Partial<Omit<Feature, "kind" | "block">>;
export function scatter(block: BlockId, options: Distribution = {}): Feature {
  return {
    attempts: 4,
    minY: 0,
    maxY: 180,
    size: 1,
    biomes: [],
    ...options,
    kind: "scatter",
    block,
  };
}
export function ore(block: BlockId, options: Distribution = {}): Feature {
  return { attempts: 3, minY: 4, maxY: 48, size: 8, biomes: [], ...options, kind: "ore", block };
}
export interface Gate {
  readonly kind: "portal";
  readonly frame: BlockId;
  readonly key: BlockId;
  readonly cooldown: number;
  /** Optional Bedrock command for player-initiated round trips without a frame. */
  readonly command?: `${string}:${string}`;
}
export function portal(
  frame: BlockId,
  key: BlockId,
  options: number | { cooldown?: number; command?: Gate["command"] } = 60,
): Gate {
  const { cooldown = 60, command } = typeof options === "number" ? { cooldown: options } : options;
  return { kind: "portal", frame, key, cooldown, command };
}
export interface WorldDefinition {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  readonly id: string;
  readonly terrain: Terrain;
  readonly biomes: readonly Biome[];
  readonly groves: readonly Grove[];
  readonly features: readonly Feature[];
  readonly structures: readonly Landmark[];
  readonly portal?: Gate;
}
export function defineDimension(
  id: string,
  settings: Terrain,
  ...parts: (Biome | Landmark | Gate | Feature | Grove)[]
): WorldDefinition {
  const gates = parts.filter((p) => p.kind === "portal");
  if (gates.length > 1) throw Error("Multiple portals for " + id);
  return {
    id,
    terrain: settings,
    groves: parts.filter((p) => p.kind === "grove"),
    features: parts.filter((p): p is Feature => p.kind === "ore" || p.kind === "scatter"),
    biomes: parts.filter((p) => p.kind === "biome"),
    structures: parts.filter((p) => p.kind === "landmark"),
    portal: gates[0],
  };
}
export { createGenerator, type Column, type Placement, type Write } from "./worldgen/terrain.mts";
export type {
  BiomeFilter, CavePlant, OreFeature, Processor, Rule,
  StructureFeature, StructureSet, StructureStart, SurfaceFeature, TemplatePool, WorldgenDefinition,
} from "./worldgen/vanilla.mts";

export function defineWorldgen(definition: WorldgenDefinition): WorldgenDefinition {
  const pools = new Set(definition.templatePools.map(pool => pool.id));
  const processors = new Set(definition.structureProcessors.map(processor => processor.id));
  for (const start of definition.structureStarts) {
    if (!pools.has(start.pool.id)) throw Error("Unregistered template pool: " + start.pool.id);
  }
  for (const pool of definition.templatePools) {
    if (pool.fallback && !pools.has(pool.fallback.id)) throw Error("Unregistered fallback: " + pool.fallback.id);
    for (const part of pool.elements) {
      if (part.processor && !processors.has(part.processor.id)) throw Error("Unregistered processor: " + part.processor.id);
    }
  }
  return definition;
}
