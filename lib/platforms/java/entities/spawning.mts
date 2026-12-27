import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type { SpawnDefinition } from "../../../../sdk/spawning.mts";
import type { Files } from "../../../build/artifacts.mts";
import { javaBiomeIds } from "../worldgen/worldgen-biomes.mts";

type Loader = "fabric" | "forge" | "neoforge";
type Spawn = NonNullable<EntityPlan["spawn"]>;
type Group = Spawn["groups"][number];

const categories: Record<SpawnDefinition["population"], Spawn["category"]> = {
  monster: "monster", animal: "creature", aquatic: "water_creature", ambient: "ambient",
};

/** Emit biome resources and return the spawn groups consumed by Java entity generation. */
export function compileJavaSpawning(
  namespace: string,
  loader: Loader,
  definitions: readonly SpawnDefinition[],
  files: Files,
): ReadonlyMap<string, Spawn> {
  const result = new Map<string, { category: Spawn["category"]; groups: Group[] }>();
  const definitionsById = new Map(definitions.map(definition => [typeof definition.entity === "string" ? definition.entity : definition.entity.id, definition]));
  function write(folder: string, name: string, value: unknown) {
    const path = `data/${namespace}/${folder}/${name}.json`;
    if (Object.hasOwn(files, path)) throw Error(`Duplicate spawn resource: ${path}`);
    files[path] = JSON.stringify(value, null, 2);
  }
  for (const { entity: base, population, rules } of definitions) {
    const id = typeof base === "string" ? base.slice("minecraft:".length) : base.id;
    if (!/^[a-z0-9_.-]+$/.test(id)) throw Error(`Invalid spawn entity ID: ${id}`);
    for (const [index, rule] of rules.entries()) {
      const values = javaBiomeIds(rule.biomes);
      const weights = new Map<string, number>();
      let total = 0;
      for (const { weight, entity } of rule.variants ?? [{ weight: 1 }]) {
        total += weight;
        const variant = entity ?? base;
        if (typeof variant === "string") continue;
        const target = variant.id;
        if (!/^[a-z0-9_.-]+$/.test(target)) throw Error(`Invalid spawn variant ID: ${target}`);
        weights.set(target, (weights.get(target) ?? 0) + weight);
      }
      const [min, max] = rule.herd?.size.map(size => Math.max(1, size)) ?? [1, 1];
      const exposure = rule.surface ? (rule.underground ? undefined : "surface")
        : rule.underground ? "underground" : undefined;
      for (const [target, weight] of weights) {
        const name = `spawn/${id}/${index}/${target}`;
        const tag = `${namespace}:${name}`;
        const category = categories[definitionsById.get(target)?.population ?? population];
        const entry = result.get(target) ?? { category, groups: [] };
        if (entry.category !== category) throw Error(`Conflicting spawn categories: ${target}`);
        entry.groups.push({
          tag, weight: rule.weight, min, max,
          medium: rule.lava ? "lava" : rule.water ? "water" : "land",
          ...(exposure ? { exposure } : {}),
          ...(rule.light ? { light: rule.light.range } : {}),
          ...(rule.height ? { height: rule.height } : {}),
          ...(rule.distance ? { distance: rule.distance } : {}),
          ...(rule.density ? { density: rule.density } : {}),
          ...(rule.difficulty ? { peaceful: rule.difficulty[0] === "peaceful" } : {}),
          ...(rule.excludedFloor ? { excludedFloor: rule.excludedFloor.map(block => typeof block === "string" ? block : namespace + ":" + block.id) } : {}),
          ...(weight < total ? { chance: weight / total } : {}),
        });
        result.set(target, entry);
        write("tags/worldgen/biome", name, { replace: false, values });
        if (loader !== "fabric") write(`${loader}/biome_modifier`, name, {
          type: `${loader}:add_spawns`, biomes: `#${tag}`,
          spawners: { type: `${namespace}:${target}`, weight: rule.weight, minCount: min, maxCount: max },
        });
      }
    }
  }
  return result;
}
