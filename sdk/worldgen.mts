import type { BlockRef } from "./resource.mts";
import { rotate } from "./worldgen/terrain.mts";

/** Static world declarations. All coordinates in templates are inclusive, relative to the bottom centre. */
export type BlockId = `${string}:${string}`;
export type Point = readonly [x: number, y: number, z: number];
/** Distances are in blocks. Centres repeat in both directions at the given spacing. */
export interface Regions {
  readonly size: number;
  /** Search this far from each centre for a level site, in multiples of 16 blocks. */
  readonly searchRadius?: number;
  readonly centers: readonly {
    readonly biome: string;
    readonly x: number;
    readonly z: number;
    readonly uplift: number;
    /** Local relief between the mapped ridges and rivers. */
    readonly landform?: "alpine" | "mesa" | "karst" | "caldera" | "dunes" | "terraces" | "crags" | "basin";
  }[];
  /** Cross sections along a crest, from the divide to the foot of the slope. */
  readonly ridges?: readonly (readonly (readonly [x: number, z: number, radius: number, rise: number])[])[];
  /** Bank-to-centre distance includes the floodplain and canyon walls. */
  readonly rivers?: readonly (readonly (readonly [x: number, z: number, radius: number])[])[];
}
export interface Terrain {
  readonly regions?: Regions;
  readonly floor?: BlockId;
  /** Keep this many layers below the surface. Ore heights are measured from the local floor. */
  readonly undergroundDepth?: number;
  /** Widen sections of the tunnel network into chambers. */
  readonly caverns?: number;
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
  /** Patch materials for exposed ground between groves. */
  readonly patches?: readonly BlockId[];
  readonly temperature: number;
  readonly moisture: number;
  readonly elevation: number;
}
export function biome(
  id: string,
  surface: BlockId,
  climate: Partial<
    Pick<Biome, "temperature" | "moisture" | "elevation" | "soil" | "ice" | "beach" | "cliff" | "patches">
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
  readonly block: BlockId | BlockRef;
  readonly from: Point;
  readonly to: Point;
}
export function box(block: BlockId | BlockRef, from: Point, to: Point = from): Box {
  return { block, from, to };
}
export interface Template {
  readonly name: string;
  readonly boxes: readonly Box[];
  readonly external?: { readonly provider: BlockId; readonly from: Point; readonly to: Point };
  /** Unrotated .mcstructure parts. `at` is relative to the landmark. Layers below its base are clipped. */
  readonly assets?: readonly { readonly path: string; readonly at: Point; readonly size: Point }[];
}
/** A rectangular set of chunk slices supplied by the pack owning this block.
 * No terrain is reserved if the block is absent. */
export function landmarkRef(name: string, provider: BlockId, [x, y, z]: Point): Template {
  if (![x, y, z].every(Number.isSafeInteger) || x % 2 || z % 2 || x < 2 || x > 512 || z < 2 || z > 512 || y < 1 || y > 256)
    throw Error("Invalid landmark size: " + name);
  return { name, boxes: [], external: { provider, from: [-x / 2, 0, -z / 2], to: [x / 2 - 1, y - 1, z / 2 - 1] } };
}
/** Publish native templates for another pack's dimension, without registering that dimension again. */
export function defineLandmarks(dimension: string, ...templates: Template[]) {
  return { dimension, templates };
}
export function template(name: string, ...boxes: Box[]): Template {
  return { name, boxes };
}
/** Native structures are placed in order, then the boxes carve connections and add detail. */
export function compound(name: string, assets: NonNullable<Template["assets"]>, ...boxes: Box[]): Template {
  return { name, assets, boxes };
}
/** Compose a reusable section in local coordinates before slicing the full structure. */
export function stamp(section: Template, offset: Point, turns: 0 | 1 | 2 | 3 = 0): Box[] {
  if (section.external || section.assets?.length) throw Error("Cannot rotate or stamp a native structure group: " + section.name);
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
  /** Preferred setting when choosing between suitable sites in a cell. */
  readonly habitat?: Habitat;
  /** Guaranteed near the named biome centre, ahead of random landmarks. */
  readonly region?: string;
  /** Limit the foundation elevation so a tall landmark fits below the build ceiling. */
  readonly maxSurfaceY?: number;
  /** Embed this many template layers below the surface air block. */
  readonly depth?: number;
  /** Place on a submerged foundation this many blocks below sea level. */
  readonly waterDepth?: number;
  /** Guaranteed first site at a chunk centre in the positive origin region. */
  readonly startingSite?: boolean;
  /** Initial mobs at template-relative positions, rotated with their building. */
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
      "region" | "habitat" | "maxSurfaceY" | "depth" | "waterDepth" | "startingSite" | "residents" | "spacing" | "blend" | "chance" | "maxSlope" | "biomes"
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
/** Local conditions within a biome, shared by the surface and its vegetation. */
export type Habitat = "bank" | "shelter" | "open" | "slope" | "ridge";
export interface Grove {
  readonly habitat?: Habitat;
  readonly kind: "grove";
  /** Grow each specimen at its world position, clipping the result into adjoining chunks. */
  readonly form?: "tree" | "rock" | "ground";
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
  options: Partial<Pick<Grove, "attempts" | "maxSlope" | "biomes" | "chance" | "form" | "habitat">>,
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
  readonly habitat?: Habitat;
  readonly kind: "scatter" | "ore";
  readonly block: BlockId | BlockRef;
  readonly attempts: number;
  readonly minY: number;
  readonly maxY: number;
  readonly size: number;
  readonly biomes: readonly string[];
}
type Distribution = Partial<Omit<Feature, "kind" | "block">>;
export function scatter(block: BlockId | BlockRef, options: Distribution = {}): Feature {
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
export function ore(block: BlockId | BlockRef, options: Omit<Distribution, "habitat"> = {}): Feature {
  return { attempts: 3, minY: 4, maxY: 48, size: 8, biomes: [], ...options, kind: "ore", block };
}
export interface Gate {
  readonly kind: "portal";
  readonly frame: BlockId;
  readonly key: BlockId;
  /** Passable block filling a lit gate. The key is only used to ignite it. */
  readonly surface?: BlockId;
  readonly cooldown: number;
  /** Optional Bedrock command for player-initiated round trips without a frame. */
  readonly command?: `${string}:${string}`;
}
export function portal(
  frame: BlockId,
  key: BlockId,
  options: number | { cooldown?: number; command?: Gate["command"]; surface?: BlockId } = 60,
): Gate {
  const { cooldown = 60, command, surface } = typeof options === "number" ? { cooldown: options } : options;
  return { kind: "portal", frame, key, cooldown, command, ...(surface !== undefined ? { surface } : {}) };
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
    structures: parts.filter((p) => p.kind === "landmark")
      .map(s => s.region && settings.regions ? { ...s, spacing: settings.regions.size } : s),
    portal: gates[0],
  };
}
export { sampleRegion, createGenerator, type Column, type Placement, type Write } from "./worldgen/terrain.mts";
export { defineFeature, defineOre, defineStructures } from "./worldgen/vanilla.mts";
export type {
  BiomeFilter, BlockFeature, UndergroundFeature, OreFeature, Processor, Rule, StructureChoice, StructureDefinitions,
  StructureFeature, StructureSet, StructureStart, SurfaceFeature, TemplatePool, WorldgenDefinition,
} from "./worldgen/vanilla.mts";

interface FogRange {
  readonly color: string;
  readonly start: number;
  readonly end: number;
}

interface AirFogRange extends FogRange {
  /** Interpret start and end as fractions of the player's render distance. Defaults to blocks. */
  readonly relativeToRenderDistance?: boolean;
}

export interface Fog {
  readonly id: string;
  readonly air: AirFogRange;
  readonly weather?: AirFogRange;
  readonly water?: FogRange & { readonly transition?: {
    readonly initialDistance: number;
    readonly initialFraction: number;
    readonly halfwaySeconds: number;
    readonly halfwayFraction: number;
    readonly durationSeconds: number;
  } };
}

export function defineFog(fog: Fog): Fog {
  return fog;
}
