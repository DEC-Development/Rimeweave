import ts from "typescript";
import type {
  EntityCondition,
  EntityPredicate,
  EntityDecisionContext,
} from "../../../sdk/entity-ai.mts";

const booleanFields = ["hasTarget", "inWater", "daytime", "onFire", "onGround"] as const;
type BooleanField = (typeof booleanFields)[number];
const comparisons: Record<number, "<" | "<=" | "==" | "!=" | ">=" | ">"> = {
  [ts.SyntaxKind.LessThanToken]: "<",
  [ts.SyntaxKind.LessThanEqualsToken]: "<=",
  [ts.SyntaxKind.EqualsEqualsToken]: "==",
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: "==",
  [ts.SyntaxKind.ExclamationEqualsToken]: "!=",
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: "!=",
  [ts.SyntaxKind.GreaterThanToken]: ">",
  [ts.SyntaxKind.GreaterThanEqualsToken]: ">=",
};
const reverse = { "<": ">", "<=": ">=", "==": "==", "!=": "!=", ">=": "<=", ">": "<" } as const;

/** Parse ordinary TS predicates into a small, portable native decision tree. */
export function compileEntityPredicate(
  predicate: EntityPredicate,
  resolveConstant?: (name: string) => unknown,
): EntityCondition {
  const source = ts.createSourceFile(
    "ai-condition.ts",
    "(" + predicate.toString() + ")",
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const statement = source.statements[0];
  const expression =
    statement && ts.isExpressionStatement(statement) ? statement.expression : undefined;
  const fn =
    expression && ts.isParenthesizedExpression(expression) ? expression.expression : expression;
  function fail(node: ts.Node | undefined): never {
    throw Error(
      "Unsupported native AI condition: " +
        (node?.getText(source) ?? predicate.toString()) +
        ". Use self.health, self.hasTarget, self.inWater, self.daytime, self.onFire, self.onGround and boolean/comparison operators.",
    );
  }
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) || fn.parameters.length !== 1)
    fail(fn);
  const binding = fn.parameters[0].name;
  const objectName = ts.isIdentifier(binding) ? binding.text : undefined;
  const destructured = new Map<string, string>();
  if (ts.isObjectBindingPattern(binding))
    for (const item of binding.elements) {
      if (!ts.isIdentifier(item.name) || item.dotDotDotToken || item.initializer) fail(item);
      const property = item.propertyName ?? item.name;
      if (!ts.isIdentifier(property)) fail(property);
      destructured.set(item.name.text, property.text);
    }
  else if (!objectName) fail(binding);
  function unwrap(node: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(node)) node = node.expression;
    return node;
  }
  function field(input: ts.Expression): keyof EntityDecisionContext | undefined {
    const node = unwrap(input);
    const name =
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === objectName
        ? node.name.text
        : ts.isIdentifier(node)
          ? destructured.get(node.text)
          : undefined;
    if (name === "health" || booleanFields.includes(name as BooleanField))
      return name as keyof EntityDecisionContext;
  }
  function constant(input: ts.Expression): unknown {
    const node = unwrap(input);
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (ts.isIdentifier(node) && !destructured.has(node.text) && node.text !== objectName)
      return resolveConstant?.(node.text);
    if (ts.isPrefixUnaryExpression(node)) {
      const v = constant(node.operand);
      if (typeof v === "number" && node.operator === ts.SyntaxKind.MinusToken) return -v;
      if (typeof v === "number" && node.operator === ts.SyntaxKind.PlusToken) return v;
    }
    if (ts.isBinaryExpression(node)) {
      const a = constant(node.left),
        b = constant(node.right);
      if (typeof a === "number" && typeof b === "number")
        switch (node.operatorToken.kind) {
          case ts.SyntaxKind.PlusToken:
            return a + b;
          case ts.SyntaxKind.MinusToken:
            return a - b;
          case ts.SyntaxKind.AsteriskToken:
            return a * b;
          case ts.SyntaxKind.SlashToken:
            return a / b;
          case ts.SyntaxKind.PercentToken:
            return a % b;
        }
    }
  }
  function lower(input: ts.Expression): EntityCondition {
    const node = unwrap(input),
      property = field(node);
    if (property && property !== "health") return { test: property };
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken)
      return { not: lower(node.operand) };
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken)
        return { all: [lower(node.left), lower(node.right)] };
      if (op === ts.SyntaxKind.BarBarToken) return { any: [lower(node.left), lower(node.right)] };
      const comparison = comparisons[op];
      if (comparison) {
        const left = field(node.left),
          right = field(node.right);
        if ((left && !right) || (right && !left)) {
          const name = (left ?? right)!,
            value = constant(left ? node.right : node.left),
            operator = left ? comparison : reverse[comparison];
          if (
            name === "health" &&
            typeof value === "number" &&
            Number.isFinite(value) &&
            value >= 0
          )
            return { test: "health", operator, value };
          if (
            name !== "health" &&
            typeof value === "boolean" &&
            (operator === "==" || operator === "!=")
          )
            return { test: name, value: operator === "==" ? value : !value };
        }
      }
    }
    return fail(node);
  }
  let body = fn.body;
  if (ts.isBlock(body)) {
    if (
      body.statements.length !== 1 ||
      !ts.isReturnStatement(body.statements[0]) ||
      !body.statements[0].expression
    )
      fail(body);
    return lower(body.statements[0].expression);
  }
  return lower(body);
}
