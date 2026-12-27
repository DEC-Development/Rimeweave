import { parseBiomePredicate, type BiomeCondition } from "../../../compiler/biome-predicate.mts";
import type { BiomeFilter } from "../../../../sdk/worldgen/vanilla.mts";

type Filter = { test: "has_biome_tag"; operator: "==" | "!="; value: string }
  | { any_of: Filter[] } | { all_of: Filter[] };

function lower(condition: BiomeCondition): Filter {
  if ("all" in condition) return { all_of: condition.all.map(lower) };
  if ("any" in condition) return { any_of: condition.any.map(lower) };
  const { property, negate } = condition;
  const tag = (value: string): Filter => ({ test: "has_biome_tag", operator: negate ? "!=" : "==", value });
  if (property === "overworld") {
    const variants = [tag("overworld"), tag("overworld_generation")];
    return negate ? { all_of: variants } : { any_of: variants };
  }
  return tag(property === "end" ? "the_end" : property.replace(/[A-Z]/g, c => "_" + c.toLowerCase()));
}

export function biomeFilters(predicate: BiomeFilter): Filter[] {
  const result = lower(parseBiomePredicate(predicate));
  return "all_of" in result ? result.all_of : [result];
}
