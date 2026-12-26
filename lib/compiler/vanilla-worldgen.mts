import type { BlockFeature, OreFeature, StructureDefinitions, WorldgenDefinition } from "../../sdk/worldgen.mts";

export function collectWorldgen(ores: OreFeature[], features: BlockFeature[], structures: Partial<StructureDefinitions>[]): WorldgenDefinition | undefined {
  if (!ores.length && !features.length && !structures.length) return;
  const definition = {
    oreFeatures: ores,
    surfaceFeatures: features.filter(feature => "replace" in feature),
    undergroundFeatures: features.filter(feature => "height" in feature),
    structureFeatures: structures.flatMap(group => group.structureFeatures ?? []),
    structureChoices: structures.flatMap(group => group.structureChoices ?? []),
    structureRules: structures.flatMap(group => group.structureRules ?? []),
    structureProcessors: structures.flatMap(group => group.structureProcessors ?? []),
    structureSets: structures.flatMap(group => group.structureSets ?? []),
    templatePools: structures.flatMap(group => group.templatePools ?? []),
    structureStarts: structures.flatMap(group => group.structureStarts ?? []),
  };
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
