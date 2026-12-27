import * as vanilla from "../../../sdk/vanilla.mts";
import { stateFunction } from "./state-function.mts";
import { nativeAttributes } from "../../../sdk/attributes.mts";
import ts from "typescript";
import { vanillaModule, type ModuleSymbols } from "./symbols.mts";
const math: Record<string, (...values: number[]) => number> = {
  min: Math.min,
  max: Math.max,
  round: Math.round,
  ceil: Math.ceil,
  floor: Math.floor,
};
export type Evaluator = ReturnType<typeof createEvaluator>;
/** Cache module constants once per compilation. Calls are resolved by the SDK registry. */
export function createEvaluator(
  symbols: ModuleSymbols,
  resolveCall: (call: ts.CallExpression) => unknown,
) {
  const { source, variables, writes, registration, vanillaImports, attributeImports, namespaces } =
    symbols;
  const cache = new Map<ts.Node, unknown>(),
    evaluating = new Set<ts.Node>();

  function unsupported(node: ts.Node): never {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
    throw Error(
      `Resource definitions require static data (bundled source ${line + 1}:${character + 1}): ${node.getText(source).slice(0, 180)}`,
    );
  }
  const callbacks = new WeakMap<Function, ts.Node>();
  function callback(node: ts.Node, text = node.getText(source)) {
    const placeholder = () => {
      throw Error("Resource callback can only run inside the game");
    };
    Object.defineProperty(placeholder, "toString", { value: () => text });
    callbacks.set(placeholder, node);
    return placeholder;
  }
  function key(name: ts.PropertyName): string {
    if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name))
      return name.text;
    if (ts.isComputedPropertyName(name)) return String(evaluate(name.expression));
    return unsupported(name);
  }
  function array(items: readonly ts.Expression[]): unknown[] {
    const result: unknown[] = [];
    for (const item of items) {
      if (ts.isSpreadElement(item)) {
        const values = evaluate(item.expression);
        if (!Array.isArray(values)) unsupported(item);
        result.push(...values);
      } else result.push(evaluate(item));
    }
    return result;
  }

  // Local expressions depend on the current permutation. Module constants keep their shared cache.
  const activeHelpers = new Set<ts.Node>();
  let scope: { root: ts.Expression; locals: ReadonlyMap<string, unknown> } | undefined;
  function evaluateState(root: ts.Expression, locals: ReadonlyMap<string, unknown>) {
    const previous = scope;
    scope = { root, locals };
    try {
      return evaluate(root);
    } finally {
      scope = previous;
    }
  }
  function evaluate(node: ts.Expression | ts.FunctionDeclaration): unknown {
    if (scope && node.pos >= scope.root.pos && node.end <= scope.root.end) {
      if (ts.isIdentifier(node) && scope.locals.has(node.text)) return scope.locals.get(node.text);
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        if (
          ts.isPropertyAccessExpression(callee) &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === "Math" &&
          !scope.locals.has("Math") &&
          !variables.has("Math") &&
          Object.hasOwn(math, callee.name.text)
        ) {
          const values = array(node.arguments);
          if (!values.every((v): v is number => typeof v === "number")) return unsupported(node);
          return math[callee.name.text](...values);
        }
        if (!ts.isIdentifier(node.expression) || scope.locals.has(node.expression.text))
          return unsupported(node);
        const name = node.expression.text;
        const helper = variables.get(name);
        if (!helper || writes.has(name) || activeHelpers.has(helper)) return unsupported(node);
        const args = array(node.arguments);
        activeHelpers.add(helper);
        try {
          return stateFunction(helper, evaluateState, name)(args);
        } finally {
          activeHelpers.delete(helper);
        }
      }
      if (ts.isFunctionLike(node)) return unsupported(node);
      return data(node);
    }
    if (cache.has(node)) return cache.get(node);
    if (evaluating.has(node)) throw Error("Circular resource definition: " + node.getText(source));
    evaluating.add(node);
    try {
      const value = data(node);
      cache.set(node, value);
      return value;
    } finally {
      evaluating.delete(node);
    }
  }
  function data(node: ts.Expression | ts.FunctionDeclaration): unknown {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isParenthesizedExpression(node)) return evaluate(node.expression);
    if (ts.isIdentifier(node)) {
      if (node.text === "undefined") return undefined;
      const registry = vanillaImports.get(node.text);
      if (registry) return vanilla[registry];
      if (namespaces.get(node.text) === vanillaModule) return vanilla;
      if (attributeImports.has(node.text)) return nativeAttributes;
      if (namespaces.get(node.text) === "@dec-development/rimeweave/attributes")
        return { nativeAttributes };
      const initializer = variables.get(node.text);
      if (initializer) return evaluate(initializer);
      return unsupported(node);
    }
    if (
      ts.isArrowFunction(node) &&
      ts.isPropertyAssignment(node.parent) &&
      ts.isObjectLiteralExpression(node.parent.parent) &&
      ts.isCallExpression(node.parent.parent.parent) &&
      registration(node.parent.parent.parent.expression) === "defineLootTable" &&
      ["drops", "pools"].includes(key(node.parent.name))
    ) {
      if (node.parameters.length || ts.isBlock(node.body)) return unsupported(node);
      const body = node.body;
      return () => evaluate(body);
    }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node))
      return callback(node);
    if (ts.isArrayLiteralExpression(node)) return array(node.elements);
    if (ts.isObjectLiteralExpression(node)) {
      const value: Record<string, unknown> = {};
      for (const property of node.properties) {
        if (ts.isSpreadAssignment(property)) {
          Object.assign(value, evaluate(property.expression));
        } else if (ts.isPropertyAssignment(property))
          value[key(property.name)] = evaluate(property.initializer);
        else if (ts.isShorthandPropertyAssignment(property))
          value[property.name.text] = evaluate(property.name);
        else if (ts.isMethodDeclaration(property) && property.body) {
          const body = `function(${property.parameters.map((parameter) => parameter.getText(source)).join(",")}) ${property.body.getText(source)}`;
          value[key(property.name)] = callback(property, body);
        } else unsupported(property);
      }
      return value;
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const base = evaluate(node.expression);
      if (base === null || typeof base !== "object") return unsupported(node);
      const name = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : String(evaluate(node.argumentExpression));
      if (!Object.hasOwn(base, name)) return unsupported(node);
      return (base as Record<string, unknown>)[name];
    }
    if (ts.isTemplateExpression(node))
      return (
        node.head.text +
        node.templateSpans
          .map((span) => String(evaluate(span.expression)) + span.literal.text)
          .join("")
      );
    if (ts.isPrefixUnaryExpression(node)) {
      const value = evaluate(node.operand);
      if (node.operator === ts.SyntaxKind.ExclamationToken) return !value;
      if (typeof value === "number" && node.operator === ts.SyntaxKind.MinusToken) return -value;
      if (typeof value === "number" && node.operator === ts.SyntaxKind.PlusToken) return value;
    }
    if (ts.isConditionalExpression(node))
      return evaluate(evaluate(node.condition) ? node.whenTrue : node.whenFalse);
    if (ts.isBinaryExpression(node)) {
      const left = evaluate(node.left),
        operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return left && evaluate(node.right);
      if (operator === ts.SyntaxKind.BarBarToken) return left || evaluate(node.right);
      const right = evaluate(node.right);
      if (operator === ts.SyntaxKind.EqualsEqualsEqualsToken) return left === right;
      if (operator === ts.SyntaxKind.ExclamationEqualsEqualsToken) return left !== right;
      if (
        operator === ts.SyntaxKind.PlusToken &&
        (typeof left === "string" || typeof right === "string")
      )
        return String(left) + String(right);
      if (typeof left === "number" && typeof right === "number") {
        switch (operator) {
          case ts.SyntaxKind.LessThanToken:
            return left < right;
          case ts.SyntaxKind.LessThanEqualsToken:
            return left <= right;
          case ts.SyntaxKind.GreaterThanToken:
            return left > right;
          case ts.SyntaxKind.GreaterThanEqualsToken:
            return left >= right;
          case ts.SyntaxKind.PlusToken:
            return left + right;
          case ts.SyntaxKind.MinusToken:
            return left - right;
          case ts.SyntaxKind.AsteriskToken:
            return left * right;
          case ts.SyntaxKind.SlashToken:
            return left / right;
          case ts.SyntaxKind.PercentToken:
            return left % right;
          case ts.SyntaxKind.AsteriskAsteriskToken:
            return left ** right;
        }
      }
    }

    if (ts.isCallExpression(node)) return resolveCall(node);
    return unsupported(node);
  }
  return { evaluate, evaluateState, callback, callbacks, array, unsupported };
}
