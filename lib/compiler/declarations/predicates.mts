import ts from "typescript";
import { compileEntityPredicate } from "../entities/predicate.mts";
import { normalizeVisualPredicates } from "../entities/visual-condition.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { ModuleSymbols } from "./symbols.mts";
import type { Evaluator } from "./evaluate.mts";
export function entityPredicates(
  { variables, writes, isSurface }: ModuleSymbols,
  evaluate: Evaluator["evaluate"],
) {
  function staticAIConstant(name: string, seen = new Set<string>()): unknown {
    if (writes.has(name))
      throw Error("Native AI condition cannot capture a mutable runtime variable: " + name);
    if (seen.has(name)) throw Error("Circular AI condition constant: " + name);
    const initializer = variables.get(name);
    if (!initializer || ts.isFunctionDeclaration(initializer)) return undefined;
    seen.add(name);
    function simple(node: ts.Expression): boolean {
      if (
        ts.isNumericLiteral(node) ||
        ts.isStringLiteral(node) ||
        node.kind === ts.SyntaxKind.TrueKeyword ||
        node.kind === ts.SyntaxKind.FalseKeyword
      )
        return true;
      if (ts.isParenthesizedExpression(node)) return simple(node.expression);
      if (ts.isIdentifier(node)) {
        const value = staticAIConstant(node.text, seen);
        return typeof value === "number" || typeof value === "boolean" || typeof value === "string";
      }
      if (ts.isPrefixUnaryExpression(node)) return simple(node.operand);
      if (ts.isBinaryExpression(node)) return simple(node.left) && simple(node.right);
      return false;
    }
    try {
      return simple(initializer) ? evaluate(initializer) : undefined;
    } finally {
      seen.delete(name);
    }
  }
  function normalizeAI(definition: EntityPlan) {
    if (!definition || typeof definition !== "object") return definition;
    const behaviors = Array.isArray(definition.behaviors) ? definition.behaviors : [];
    const states = Object.values(definition.stateMachine?.states ?? {}).flatMap((state) =>
      Array.isArray(state?.behaviors) ? state.behaviors : [],
    );
    for (const behavior of [...behaviors, ...states]) {
      if (behavior && "when" in behavior && typeof behavior.when === "function") {
        behavior.when = compileEntityPredicate(behavior.when, staticAIConstant);
      }
    }
    normalizeVisualPredicates(definition, (name) => {
      const node = variables.get(name);
      if (
        node &&
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        isSurface(node.expression.expression) &&
        node.expression.name.text === "property"
      )
        return evaluate(node);
      return staticAIConstant(name);
    });
    return definition;
  }

  return { normalizeAI, staticAIConstant };
}
