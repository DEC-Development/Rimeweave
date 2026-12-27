import type { AnimationContext } from "../../../../sdk/entity-visuals.mts";
import type { VisualProperty } from "../../../../sdk/visual-property.mts";

export type Field = keyof AnimationContext;
type Value = number | boolean | string | undefined;
export type Expr =
  | { property: VisualProperty }
  | { field: Field }
  | { value: Value }
  | { not: Expr }
  | { op: string; left: Expr; right: Expr }
  | { call: string; args: Expr[] }
  | { condition: Expr; yes: Expr; no: Expr };

export const fields: Record<Field, "boolean" | "number" | "behavior"> = {
  behavior: "behavior",
  moving: "boolean",
  speed: "number",
  age: "number",
  onGround: "boolean",
  inWater: "boolean",
  onFire: "boolean",
  hurt: "boolean",
  health: "number",
  elapsed: "number",
  finished: "boolean",
  anyFinished: "boolean",
  lookPitch: "number",
  lookYaw: "number",
  bodyYaw: "number",
  sneaking: "boolean",
  swimming: "boolean",
  usingItem: "boolean",
  baby: "boolean",
  groundSpeed: "number",
  distanceMoved: "number",
  sprinting: "boolean",
  jumping: "boolean",
  attackProgress: "number",
  hasTarget: "boolean",
  targetPitch: "number",
  targetYaw: "number",
};

export type CachedPredicate = ((state: AnimationContext) => number | boolean) & {
  $visualExpression?: Expr;
};

export const equality = new Set(["==", "!="]);
const comparison = new Set(["<", ">", "<=", ">="]);

export function expressionType(expression: Expr): "boolean" | "number" | "behavior" {
  if ("property" in expression) return typeof expression.property.initial === "boolean" ? "boolean" : "number";
  if ("field" in expression) return fields[expression.field];
  if ("value" in expression)
    return typeof expression.value === "number"
      ? "number"
      : typeof expression.value === "boolean"
        ? "boolean"
        : "behavior";
  if ("not" in expression) return "boolean";
  if ("call" in expression) return "number";
  if ("condition" in expression) return expressionType(expression.yes);
  return ["&&", "||", ...equality, ...comparison].includes(expression.op) ? "boolean" : "number";
}

export function isVisualProperty(value: unknown): value is VisualProperty {
  return typeof value === "function" && "key" in value && "initial" in value;
}
