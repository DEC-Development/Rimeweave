import type { VisualNumber } from "../../../../sdk/entity-visuals.mts";
import type { CachedPredicate, Expr } from "./expression.mts";
import { parseVisualPredicate } from "./parse.mts";

/** Server hit tests may depend on the shared clip clock, never on a viewer's state. */
export function clockSampler(value: VisualNumber): (elapsed: number) => number {
  if (typeof value === "number") return () => value;
  const expression = (value as CachedPredicate).$visualExpression ?? parseVisualPredicate(value, undefined, "number");
  function compile(node: Expr): (t: number) => number {
    if ("value" in node && typeof node.value === "number") {
      const n = node.value;
      return () => n;
    }
    if ("field" in node && node.field === "elapsed") return t => t;
    if ("call" in node) {
      const fn = Math[node.call as keyof Math] as (...args: number[]) => number;
      const args = node.args.map(compile);
      return t => fn(...args.map(arg => arg(t)));
    }
    if ("condition" in node) {
      const condition = compile(node.condition), yes = compile(node.yes), no = compile(node.no);
      return t => condition(t) ? yes(t) : no(t);
    }
    if ("op" in node) {
      const a = compile(node.left), b = compile(node.right);
      switch (node.op) {
        case "+": return t => a(t) + b(t);
        case "-": return t => a(t) - b(t);
        case "*": return t => a(t) * b(t);
        case "/": return t => a(t) / b(t);
        case "%": return t => a(t) % b(t);
        case "==": return t => Number(a(t) === b(t));
        case "!=": return t => Number(a(t) !== b(t));
        case "&&": return t => a(t) && b(t);
        case "||": return t => a(t) || b(t);
        case "<": return t => Number(a(t) < b(t));
        case ">": return t => Number(a(t) > b(t));
        case "<=": return t => Number(a(t) <= b(t));
        case ">=": return t => Number(a(t) >= b(t));
      }
    }
    throw Error("Model hitboxes only support constants and elapsed clip time");
  }
  return compile(expression);
}
