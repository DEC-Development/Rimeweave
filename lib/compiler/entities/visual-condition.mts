import ts from "typescript";
import type {
  AnimationContext,
  AnimationPredicate,
  VisualNumber,
  EntityMaterial,
} from "../../../sdk/entity-visuals.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import { actionProperty } from "../../../sdk/entity-action-runtime.mts";
import { nativeStateId } from "../../../sdk/entity-runtime.mts";

type Field = keyof AnimationContext;
type Value = number | boolean | string | undefined;
type Expr =
  | { field: Field }
  | { value: Value }
  | { not: Expr }
  | { op: string; left: Expr; right: Expr }
  | { call: string; args: Expr[] }
  | { condition: Expr; yes: Expr; no: Expr };
const fields: Record<Field, "boolean" | "number" | "behavior"> = {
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
};
const operators: Record<number, string> = {
  [ts.SyntaxKind.AmpersandAmpersandToken]: "&&",
  [ts.SyntaxKind.BarBarToken]: "||",
  [ts.SyntaxKind.EqualsEqualsToken]: "==",
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: "==",
  [ts.SyntaxKind.ExclamationEqualsToken]: "!=",
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: "!=",
  [ts.SyntaxKind.LessThanToken]: "<",
  [ts.SyntaxKind.GreaterThanToken]: ">",
  [ts.SyntaxKind.LessThanEqualsToken]: "<=",
  [ts.SyntaxKind.GreaterThanEqualsToken]: ">=",
  [ts.SyntaxKind.PlusToken]: "+",
  [ts.SyntaxKind.MinusToken]: "-",
  [ts.SyntaxKind.AsteriskToken]: "*",
  [ts.SyntaxKind.SlashToken]: "/",
  [ts.SyntaxKind.PercentToken]: "%",
};
const equality = new Set(["==", "!="]),
  comparison = new Set(["<", ">", "<=", ">="]);
function expressionType(expression: Expr): "boolean" | "number" | "behavior" {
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
export function parseVisualPredicate(
  predicate: AnimationPredicate | ((state: AnimationContext) => number),
  resolveConstant?: (name: string) => unknown,
  expected: "boolean" | "number" = "boolean",
): Expr {
  if ("$action" in predicate && typeof predicate.$action === "string")
    return { op: "==", left: { field: "behavior" }, right: { value: predicate.$action } };
  const source = ts.createSourceFile(
    "visual-condition.ts",
    "(" + predicate.toString() + ")",
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const statement = source.statements[0];
  const fail = (node?: ts.Node): never => {
    throw Error(
      "Unsupported animation condition: " +
        (node?.getText(source) ?? predicate.toString()) +
        ". Use client animation context fields, constants and ordinary TS operators.",
    );
  };
  if (!statement || !ts.isExpressionStatement(statement)) return fail(statement);
  const value = statement.expression;
  const fn = ts.isParenthesizedExpression(value) ? value.expression : value;
  if (!(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) || fn.parameters.length !== 1)
    return fail(fn);
  const binding = fn.parameters[0].name;
  const objectName = ts.isIdentifier(binding) ? binding.text : undefined;
  const destructured = new Map<string, Field>();
  if (ts.isObjectBindingPattern(binding))
    for (const element of binding.elements) {
      const key = element.propertyName ?? element.name;
      if (
        !ts.isIdentifier(key) ||
        !ts.isIdentifier(element.name) ||
        element.initializer ||
        element.dotDotDotToken ||
        !Object.hasOwn(fields, key.text)
      )
        return fail(element);
      destructured.set(element.name.text, key.text as Field);
    }
  else if (!objectName) return fail(binding);
  function lower(node: ts.Expression): Expr {
    if (ts.isParenthesizedExpression(node)) return lower(node.expression);
    if (ts.isNumericLiteral(node)) {
      const value = Number(node.text);
      if (!Number.isFinite(value)) return fail(node);
      return { value };
    }
    if (ts.isStringLiteral(node)) return { value: node.text };
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
      return { value: node.kind === ts.SyntaxKind.TrueKeyword };
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === objectName &&
      Object.hasOwn(fields, node.name.text)
    )
      return { field: node.name.text as Field };
    if (ts.isIdentifier(node)) {
      const field = destructured.get(node.text);
      if (field) return { field };
      if (node.text === "undefined") return { value: undefined };
      const constant = resolveConstant?.(node.text);
      if (
        typeof constant === "string" ||
        typeof constant === "boolean" ||
        (typeof constant === "number" && Number.isFinite(constant))
      )
        return { value: constant };
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Math" &&
      node.name.text === "PI"
    )
      return { value: Math.PI };
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "Math"
    ) {
      const name = node.expression.name.text,
        arity: Record<string, number> = {
          sin: 1,
          cos: 1,
          abs: 1,
          floor: 1,
          ceil: 1,
          sqrt: 1,
          min: 2,
          max: 2,
          pow: 2,
        };
      if (arity[name] !== node.arguments.length) return fail(node);
      const args = node.arguments.map(lower);
      if (args.some((arg) => expressionType(arg) !== "number")) return fail(node);
      return { call: name, args };
    }
    if (ts.isConditionalExpression(node)) {
      const condition = lower(node.condition),
        yes = lower(node.whenTrue),
        no = lower(node.whenFalse);
      if (expressionType(condition) !== "boolean" || expressionType(yes) !== expressionType(no))
        return fail(node);
      return { condition, yes, no };
    }
    if (ts.isPrefixUnaryExpression(node)) {
      const operand = lower(node.operand),
        type = expressionType(operand);
      if (node.operator === ts.SyntaxKind.ExclamationToken && type === "boolean")
        return { not: operand };
      if (node.operator === ts.SyntaxKind.MinusToken && type === "number")
        return { op: "-", left: { value: 0 }, right: operand };
    }
    if (ts.isBinaryExpression(node)) {
      const op = operators[node.operatorToken.kind],
        left = lower(node.left),
        right = lower(node.right),
        a = expressionType(left),
        b = expressionType(right);
      if (op && a === b) {
        if (
          (a === "boolean" && ["&&", "||", "==", "!="].includes(op)) ||
          (a === "number" && !["&&", "||"].includes(op)) ||
          (a === "behavior" && equality.has(op))
        )
          return { op, left, right };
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
      return fail(body);
    body = body.statements[0].expression;
  }
  const parsed = lower(body);
  if (expressionType(parsed) !== expected) return fail(body);
  return parsed;
}

type CachedPredicate = ((state: AnimationContext) => number | boolean) & {
  $visualExpression?: Expr;
};
export function normalizeVisualPredicates(
  entity: EntityPlan,
  resolveConstant?: (name: string) => unknown,
) {
  function compile(predicate: AnimationPredicate | undefined) {
    if (predicate) {
      if (typeof predicate !== "function")
        throw Error("Animation condition must be a TS predicate");
      if ("$actionChannel" in predicate && predicate.$actionChannel !== "main") return;
      Object.defineProperty(predicate, "$visualExpression", {
        value: parseVisualPredicate(predicate, resolveConstant),
        configurable: true,
      });
    }
  }
  function numeric(value: VisualNumber | undefined) {
    if (typeof value === "function")
      Object.defineProperty(value, "$visualExpression", {
        value: parseVisualPredicate(value, resolveConstant, "number"),
        configurable: true,
      });
  }
  function compileMaterial(material: EntityMaterial | undefined) {
    for (const value of material?.tint ?? []) numeric(value);
    for (const value of [...(material?.uv?.offset ?? []), ...(material?.uv?.scale ?? [])])
      numeric(value);
  }
  const poses = [
    ...Object.values(entity.stateMachine?.states ?? {}).map((state) => state.animation),
    ...Object.values(entity.parallelActions ?? {}).map(action => action.state.animation),
    ...Object.values(entity.client?.controller?.states ?? {}),
  ];
  for (const pose of poses)
    for (const playback of pose?.play ?? [])
      if (typeof playback !== "string") {
        compile(playback.when);
        numeric(playback.weight);
      }
  for (const state of Object.values(entity.client?.controller?.states ?? {}))
    for (const transition of state.transitions ?? []) compile(transition.when);
  for (const condition of Object.values(entity.client?.render?.visibility ?? {}))
    compile(condition);
  compileMaterial(entity.client?.render?.material);
  for (const layer of entity.client?.render?.layers ?? []) {
    compile(layer.when);
    compileMaterial(layer.material);
    for (const variant of layer.variants ?? []) compile(variant.when);
  }
}

/** The same checked condition lowers to native Molang or Java. No JS runs on clients. */
export function visualCondition(
  predicate: AnimationPredicate | undefined,
  entity: EntityPlan,
  namespace: string,
  target: "java" | "bedrock",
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
  target: "java" | "bedrock",
  inController = true,
  unitInterval = false,
) {
  if (typeof value === "number" && !Number.isFinite(value))
    throw Error("Visual number must be finite");
  const expression =
    typeof value === "number"
      ? { value }
      : ((value as CachedPredicate).$visualExpression ??
        parseVisualPredicate(value, undefined, "number"));
  if (expressionType(expression) !== "number") throw Error("Expected numeric visual expression");
  const result = emitVisualExpression(expression, entity, namespace, target, inController);
  return unitInterval
    ? target === "java"
      ? `clampVisual(${result})`
      : `math.clamp(${result},0,1)`
    : result;
}

function emitVisualExpression(
  expression: Expr,
  entity: EntityPlan,
  namespace: string,
  target: "java" | "bedrock",
  inController: boolean,
) {
  const java = target === "java";
  const names: Record<Exclude<Field, "behavior">, string> = java
    ? {
        moving: "moving",
        speed: "speed",
        age: "visualAge",
        onGround: "entity.onGround()",
        inWater: "entity.isInWater()",
        onFire: "entity.isOnFire()",
        hurt: "(entity.hurtTime>0)",
        health: "entity.getHealth()",
        elapsed: "elapsed",
        finished: "finished",
      }
    : {
        moving: "query.is_moving",
        speed: "query.modified_move_speed",
        age: "query.life_time",
        onGround: "query.is_on_ground",
        inWater: "query.is_in_water",
        onFire: "query.is_on_fire",
        hurt: "(query.hurt_time>0)",
        health: "query.health",
        elapsed: "query.state_time",
        finished: "query.all_animations_finished",
      };
  function emit(node: Expr): string {
    if ("field" in node) {
      if (node.field === "behavior") throw Error("Compare behavior with a state name");
      if (!inController && (node.field === "elapsed" || node.field === "finished"))
        throw Error("Render conditions cannot read animation-state time");
      return names[node.field];
    }
    if ("value" in node) {
      if (typeof node.value === "number") return java ? `${node.value}d` : String(node.value);
      if (typeof node.value === "boolean")
        return java ? String(node.value) : node.value ? "1.0" : "0.0";
      throw Error("Animation state name must be compared with behavior");
    }
    if ("not" in node) return `!(${emit(node.not)})`;
    if ("call" in node) {
      const args = node.args.map(emit);
      if (!java && (node.call === "sin" || node.call === "cos"))
        return `math.${node.call}((${args[0]})*${180 / Math.PI})`;
      return `${java ? "Math" : "math"}.${node.call}(${args.join(",")})`;
    }
    if ("condition" in node) return `(${emit(node.condition)}?${emit(node.yes)}:${emit(node.no)})`;
    if (expressionType(node.left) === "behavior") {
      const field = "field" in node.left ? node.left : node.right,
        constant = field === node.left ? node.right : node.left;
      if (!("field" in field) || field.field !== "behavior" || !("value" in constant))
        throw Error("Compare behavior with a literal state name");
      const name = constant.value;
      if (
        name !== undefined &&
        (typeof name !== "string" || !Object.hasOwn(entity.stateMachine?.states ?? {}, name))
      )
        throw Error("Unknown behavior state in animation: " + name);
      if (java)
        return `${node.op === "!=" ? "!" : ""}java.util.Objects.equals(behaviorState,${name === undefined ? "null" : JSON.stringify(name)})`;
      if (name === undefined)
        return entity.stateMachine
          ? node.op === "=="
            ? "0.0"
            : "1.0"
          : node.op === "=="
            ? "1.0"
            : "0.0";
      return `(query.property('${namespace}:state') ${node.op} ${nativeStateId(name)})`;
    }
    if (!java && node.op === "%") return `math.mod(${emit(node.left)},${emit(node.right)})`;
    return `(${emit(node.left)} ${node.op} ${emit(node.right)})`;
  }
  return emit(expression);
}
