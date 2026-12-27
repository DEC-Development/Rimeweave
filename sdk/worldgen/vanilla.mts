import type { BlockType, BlockRef } from "../resource.mts";

/** 主世界单方块地物。概率为每次尝试的百分比。 */
export interface SurfaceFeature {
  readonly id: string;
  readonly block: BlockType;
  readonly biomes: BiomeFilter;
  readonly atOriginHeight?: boolean;
  readonly enforceSurvival?: boolean;
  readonly scatter?: { readonly attempts: number; readonly chance: number; readonly horizontalRange: readonly [number, number] };
  readonly attempts: number;
  readonly chance: number;
  readonly replace: readonly BlockType[];
  readonly ground: readonly BlockType[];
}

/** 原生矿脉：每次生成数量、区块尝试次数与高度均独立声明。 */
export interface OreFeature {
  readonly id: string;
  readonly block: BlockType;
  readonly replaces: readonly BlockType[];
  readonly biomes: BiomeFilter;
  readonly size: number;
  readonly attempts: number;
  readonly height: readonly [number, number];
}

/** 结构地物引用项目内的二进制模板，朝向随机。 */
export interface StructureFeature {
  readonly template: string;
  readonly radius: number;
  readonly grounded: boolean;
}

/** 地下地物：仅在地面生长，群系与垂直范围各自指定。 */
export interface UndergroundFeature {
  readonly block: BlockRef;
  readonly biomes: BiomeFilter;
  readonly attempts: number;
  readonly height: readonly [number, number];
  readonly ground: readonly BlockType[];
}

/** 每个内层数组是同一个有序处理器；不同处理器顺序应用。 */
type Block = BlockType;
export type Rule = readonly [input: Block, output: Block, chance: number];
export type Processor = { readonly id: string; readonly groups: readonly (readonly Rule[])[] };

/** 按结构指定独立盐值、区块间距与最小分隔。 */
export type StructureSet = {
  /** Use the original placement only on a backend without the alternative dimension. */
  readonly fallbackFor?: import("../worldgen.mts").WorldDefinition;
  readonly id: string; readonly salt: number; readonly separation: number; readonly spacing: number;
};

/** Predicates can combine biome properties with &&, || and !. */
export type BiomeFilter = (biome: Readonly<Record<
  "spawnEndermen" | "deepDark" | "mushroomIsland" | "warpedForest" | "monster" | "animal" | "soulSandValley" |
  "lushCaves" | "netherWastes" | "overworld" | "ocean" | "frozen" | "plains" | "river" | "lakes" | "mountain" | "hills" | "basaltDeltas" | "beach" | "mesa" | "taiga" | "forest" | "hill" | "extremeHills" | "crimsonForest" | "jungle" | "end" | "cold" | "ice" | "darkOak" | "mangroveSwamp" | "warm" | "soulsandValley" | "nether" | "savanna" | "flowerForest" | "desert" | "swamp" | "cherryGrove", boolean>>) => boolean;

export interface StructureStart {
  readonly id: string;
  readonly biomes: BiomeFilter;
  readonly pool: TemplatePool;
  readonly phase?: "terrain" | "underground";
  readonly depth: number;
  readonly height: number | readonly [number, number];
  readonly terrain?: "none" | "blend" | "bury";
  readonly surface?: boolean;
  readonly padding?: readonly [number, number];
  readonly maxDistance?: number;
}

/** 结构片段的权重默认为一，投影默认为刚性。 */
export type PoolElement = {
  readonly template: string; readonly processor?: Processor; readonly followTerrain?: boolean; readonly weight?: number;
};
export interface TemplatePool { readonly id: string; readonly fallback?: TemplatePool; readonly elements: readonly PoolElement[] }

export interface StructureChoice {
  readonly id: string;
  readonly features: readonly StructureFeature[];
}

export type BlockFeature = SurfaceFeature | UndergroundFeature;

export function defineOre(ore: OreFeature): OreFeature {
  return ore;
}

export function defineFeature<const T extends BlockFeature>(feature: T): T {
  return feature;
}

/** Group related structure declarations without requiring unused categories. */
export function defineStructures<const T extends Partial<StructureDefinitions>>(structures: T): T {
  return structures;
}

export interface WorldgenDefinition extends StructureDefinitions {
  readonly surfaceFeatures: readonly SurfaceFeature[];
  readonly oreFeatures: readonly OreFeature[];
  readonly undergroundFeatures: readonly UndergroundFeature[];
}

export interface StructureDefinitions {
  readonly structureFeatures: readonly StructureFeature[];
  readonly structureChoices: readonly StructureChoice[];
  readonly structureRules: readonly (
    | { readonly id: string; readonly target: StructureFeature | StructureChoice; readonly chance: number; readonly kind: "surface"; readonly biomes: BiomeFilter }
    | { readonly id: string; readonly target: StructureFeature | StructureChoice; readonly chance: number; readonly kind: "fixed"; readonly biomes: BiomeFilter; readonly height: readonly [number, number] }
    | { readonly id: string; readonly target: StructureFeature | StructureChoice; readonly chance: number; readonly kind: "underground"; readonly biomes: BiomeFilter; readonly height: readonly [number, number]; readonly ceilingOffset: number }
  )[];
  readonly structureProcessors: readonly Processor[];
  readonly structureSets: readonly StructureSet[];
  readonly templatePools: readonly TemplatePool[];
  readonly structureStarts: readonly StructureStart[];
}
