import type { AnimationPredicate, VisualNumber } from "../../../sdk/entity-visuals.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import { actionProperty } from "../../../sdk/entity-action-runtime.mts";
import { nativeStateId } from "../../../sdk/entity-runtime.mts";
import { emitVisualExpression, type VisualTarget } from "./visual/emit.mts";
import { expressionType, type CachedPredicate } from "./visual/expression.mts";
import { parseVisualPredicate } from "./visual/parse.mts";

export type { VisualTarget };
export { parseVisualPredicate };
export { normalizeVisualPredicates } from "./visual/normalize.mts";
export { visualFormula } from "./visual/formula.mts";
export { clockSampler } from "./visual/clock.mts";

/** The same checked condition lowers to native Molang or Java. No JS runs on clients. */
export function visualCondition(
  predicate: AnimationPredicate | undefined,
  entity: EntityPlan,
  namespace: string,
  target: VisualTarget,
  inController = true,
) {
  if (!predicate) return target === "java" ? "true" : "1.0";
  if ("$actionChannel" in predicate && typeof predicate.$actionChannel === "string" &&
      predicate.$actionChannel !== "main" && "$action" in predicate && typeof predicate.$action === "string") {
    const channel = predicate.$actionChannel, name = predicate.$action;
    return target === "java"
      ? `java.util.Objects.equals(actionState.apply(entity,${JSON.stringify(channel)}),${JSON.stringify(name)})`
      : `query.property('${namespace}:${actionProperty(channel)}') == ${nativeStateId(name)}`;
  }
  const expression =
    (predicate as CachedPredicate).$visualExpression ?? parseVisualPredicate(predicate);
  return emitVisualExpression(expression, entity, namespace, target, inController);
}

export function visualNumber(
  value: VisualNumber,
  entity: EntityPlan,
  namespace: string,
  target: VisualTarget,
  inController = true,
  unitInterval = false,
  clock: "state" | "clip" = "state",
) {
  if (typeof value === "number" && !Number.isFinite(value))
    throw Error("Visual number must be finite");
  const expression =
    typeof value === "number"
      ? { value }
      : ((value as CachedPredicate).$visualExpression ??
        parseVisualPredicate(value, undefined, "number"));
  if (expressionType(expression) !== "number") throw Error("Expected numeric visual expression");
  const result = emitVisualExpression(expression, entity, namespace, target, inController, clock);
  return unitInterval
    ? target === "java"
      ? `clampVisual(${result})`
      : `math.clamp(${result},0,1)`
    : result;
}
