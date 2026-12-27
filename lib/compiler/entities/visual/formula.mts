import type { AnimationContext, VisualNumber } from "../../../../sdk/entity-visuals.mts";
import type { CachedPredicate, Expr } from "./expression.mts";
import { parseVisualPredicate } from "./parse.mts";

/** Inline existing animation inputs into a compiler-owned formula. Fold static poses for server rigs. */
export function visualFormula<K extends string>(
  inputs: Record<K, VisualNumber>,
  formula: (values: Record<K, number>) => number,
): VisualNumber {
  const expressions = new Map<string, Expr>();
  let constant = true;
  for (const key of Object.keys(inputs) as K[]) {
    const input = inputs[key];
    if (typeof input === "number") {
      if (!Number.isFinite(input)) throw Error("Invalid visual input: " + key);
      expressions.set(key, { value: input });
    } else {
      if (typeof input !== "function") throw Error("Missing visual input: " + key);
      constant = false;
      expressions.set(key, (input as CachedPredicate).$visualExpression ?? parseVisualPredicate(input, undefined, "number"));
    }
  }
  if (constant) return formula(inputs as Record<K, number>);
  const expression = parseVisualPredicate(formula as unknown as (state: AnimationContext) => number,
    undefined, "number", expressions);
  return Object.assign((state: AnimationContext) => {
    const values = {} as Record<K, number>;
    for (const key of Object.keys(inputs) as K[]) {
      const input = inputs[key];
      values[key] = typeof input === "number" ? input : input(state);
    }
    return formula(values);
  }, { $visualExpression: expression });
}
