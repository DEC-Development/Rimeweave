import ts from "typescript";
import type { ParticleVariables } from "../../../sdk/particles.mts";
import { functions, number, type Expression } from "./expression.mts";
import { captureMarker } from "./captures.mts";

/** Compile an ordinary, side-effect-free TypeScript numeric callback to a neutral expression. */
export function compileParticleExpression(
  input: unknown,
  defaults: Readonly<ParticleVariables>,
): Expression {
  if (typeof input === "number" && Number.isFinite(input)) return number(input);
  if (typeof input !== "function")
    throw Error("Expected a finite number or a TypeScript particle expression callback");
  const file = ts.createSourceFile(
    "particle-expression.ts",
    `(${input.toString()})`,
    ts.ScriptTarget.ESNext,
    true,
  );
  const statement = file.statements[0];
  if (!ts.isExpressionStatement(statement) || !ts.isParenthesizedExpression(statement.expression))
    throw Error("Invalid particle callback");
  const callback = statement.expression.expression;
  if (
    (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) ||
    callback.parameters.length > 1 ||
    callback.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
  )
    throw Error(
      "Particle expression must be a synchronous callback with at most one context parameter",
    );

  const bindings = new Map<string, string[]>();
  function bind(name: ts.BindingName, path: string[]) {
    if (ts.isIdentifier(name)) {
      bindings.set(name.text, path);
      return;
    }
    if (!ts.isObjectBindingPattern(name))
      throw Error("Use a context parameter or object destructuring in particle expressions");
    for (const field of name.elements) {
      if (
        field.initializer ||
        field.dotDotDotToken ||
        (field.propertyName && !ts.isIdentifier(field.propertyName))
      )
        throw Error("Unsupported particle callback binding");
      const key = field.propertyName?.getText(file) ?? field.name.getText(file);
      bind(field.name, [...path, key]);
    }
  }
  if (callback.parameters.length) bind(callback.parameters[0].name, []);

  function access(node: ts.Expression): string[] | undefined {
    if (ts.isIdentifier(node)) return bindings.get(node.text);
    if (ts.isPropertyAccessExpression(node)) {
      const path = access(node.expression);
      if (path) return [...path, node.name.text];
    }
    if (ts.isElementAccessExpression(node)) {
      const path = access(node.expression),
        index = node.argumentExpression;
      if (path && (ts.isNumericLiteral(index) || ts.isStringLiteral(index)))
        return [...path, index.text];
    }
    return undefined;
  }
  function emit(node: ts.Expression): Expression {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text===captureMarker) {
      const name=node.arguments[0];
      if(node.arguments.length!==1||!ts.isStringLiteral(name)||!/^rw_capture_\d+$/.test(name.text)) throw Error("Invalid compiled particle capture");
      return {kind:"variable",name:name.text};
    }
    const path = access(node);
    if (path) {
      const name = path.join(".");
      if (name === "particle.age") return { kind: "particle", field: "age" };
      if (name === "particle.lifetime") return { kind: "particle", field: "lifetime" };
      if (name === "emitter.age") return { kind: "emitter", field: "age" };
      if (/^emitter\.random\.[0-3]$/.test(name))
        return { kind: "emitter", field: `random${(Number(path[2]) + 1) as 1 | 2 | 3 | 4}` };
      if (name === "frameAlpha") return { kind: "particle", field: "frame" };
      if (/^particle\.random\.[0-3]$/.test(name))
        return { kind: "particle", field: `random${(Number(path[2]) + 1) as 1 | 2 | 3 | 4}` };
      if (path.length === 2 && path[0] === "vars" && Object.hasOwn(defaults, path[1]))
        return { kind: "variable", name: path[1], fallback: number(defaults[path[1]]) };
      throw Error("Unknown particle expression context member: " + name);
    }
    if (ts.isNumericLiteral(node)) {
      const value = Number(node.text);
      if (!Number.isFinite(value)) throw Error("Non-finite particle expression constant");
      return number(value);
    }
    if (node.kind === ts.SyntaxKind.TrueKeyword) return number(1);
    if (node.kind === ts.SyntaxKind.FalseKeyword) return number(0);
    if (ts.isParenthesizedExpression(node))
      return { kind: "group", expression: emit(node.expression) };
    if (ts.isPrefixUnaryExpression(node)) {
      const op =
        node.operator === ts.SyntaxKind.PlusToken
          ? "+"
          : node.operator === ts.SyntaxKind.MinusToken
            ? "-"
            : node.operator === ts.SyntaxKind.ExclamationToken
              ? "!"
              : null;
      if (op) return { kind: "unary", operator: op, operand: emit(node.operand) };
    }
    if (ts.isBinaryExpression(node)) {
      const a = emit(node.left),
        b = emit(node.right),
        op = node.operatorToken.getText(file);
      if (
        [
          "+",
          "-",
          "*",
          "/",
          "%",
          "<",
          "<=",
          ">",
          ">=",
          "==",
          "!=",
          "===",
          "!==",
          "&&",
          "||",
        ].includes(op)
      )
        return {
          kind: "binary",
          operator: op === "===" ? "==" : op === "!==" ? "!=" : op,
          left: a,
          right: b,
        };
      if (op === "**") return { kind: "call", name: "pow", args: [a, b] };
    }
    if (ts.isConditionalExpression(node))
      return {
        kind: "conditional",
        condition: emit(node.condition),
        yes: emit(node.whenTrue),
        no: emit(node.whenFalse),
      };
    if (ts.isPropertyAccessExpression(node) && node.expression.getText(file) === "Math") {
      if (node.name.text === "PI") return number(Math.PI);
      if (node.name.text === "E") return number(Math.E);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.expression.getText(file) === "Math"
    ) {
      const name = node.expression.name.text,
        args = node.arguments.map(emit);
      if (name === "random" && args.length === 0)
        return { kind: "call", name, args: [number(0), number(1)] };
      if (
        ["abs", "sqrt", "floor", "ceil", "round", "sin", "cos", "exp", "pow", "min", "max"].includes(
          name,
        ) &&
        functions[name] === args.length
      )
        return { kind: "call", name, args };
    }
    throw Error("Unsupported TypeScript particle expression: " + node.getText(file));
  }
  let body = callback.body;
  if (ts.isBlock(body)) {
    if (
      body.statements.length !== 1 ||
      !ts.isReturnStatement(body.statements[0]) ||
      !body.statements[0].expression
    )
      throw Error(
        "Particle callbacks must contain a numeric expression or a single return statement",
      );
    body = body.statements[0].expression;
  }
  return emit(body);
}
