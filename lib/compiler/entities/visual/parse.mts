import ts from "typescript";
import type { AnimationContext, AnimationPredicate } from "../../../../sdk/entity-visuals.mts";
import {
  equality,
  expressionType,
  fields,
  isVisualProperty,
  type Expr,
  type Field,
} from "./expression.mts";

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

export function parseVisualPredicate(
  predicate: AnimationPredicate | ((state: AnimationContext) => number),
  resolveConstant?: (name: string) => unknown,
  expected: "boolean" | "number" = "boolean",
  inputs?: ReadonlyMap<string, Expr>,
): Expr {
  if (isVisualProperty(predicate)) return { property: predicate };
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
  const locals=new Map<string,Expr>();
  function lower(node: ts.Expression): Expr {
    if (ts.isParenthesizedExpression(node)) return lower(node.expression);
    if (inputs && ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
        node.expression.text === objectName) return inputs.get(node.name.text) ?? fail(node);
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
      const local=locals.get(node.text);if(local)return local;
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
          tan: 1,
          asin: 1,
          acos: 1,
          atan: 1,
          atan2: 2,
          exp: 1,
          log: 1,
          round: 1,
          abs: 1,
          floor: 1,
          ceil: 1,
          trunc: 1,
          sign: 1,
          sqrt: 1,
          min: 2,
          max: 2,
          pow: 2,
          hypot: 2,
        };
      const args = node.arguments.map(lower);
      if (args.some((arg) => expressionType(arg) !== "number")) return fail(node);
      if (["min","max"].includes(name) && args.length>0)
        return args.reduce((left,right)=>({call:name,args:[left,right]}));
      if (arity[name] !== node.arguments.length) return fail(node);
      return { call: name, args };
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.arguments.length === 1
      && ts.isIdentifier(node.arguments[0]) && node.arguments[0].text === objectName) {
      const property = resolveConstant?.(node.expression.text);
      if (isVisualProperty(property)) return { property };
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
      if (node.operatorToken.kind===ts.SyntaxKind.AsteriskAsteriskToken) {
        const args=[lower(node.left),lower(node.right)];
        if(args.every(arg=>expressionType(arg)==="number"))return {call:"pow",args};
        return fail(node);
      }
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
  const body=fn.body;
  function block(statements: readonly ts.Statement[], fallback?:()=>Expr): Expr {
    const saved=new Map(locals);
    try {
      for (const [index,statement] of statements.entries()) {
        if(ts.isVariableStatement(statement)&&(statement.declarationList.flags&ts.NodeFlags.Const)) {
          for(const declaration of statement.declarationList.declarations) {
            if(!ts.isIdentifier(declaration.name)||!declaration.initializer)return fail(declaration);
            locals.set(declaration.name.text,lower(declaration.initializer));
          }
          continue;
        }
        if(ts.isReturnStatement(statement)&&statement.expression)return lower(statement.expression);
        if(ts.isIfStatement(statement)) {
          const condition=lower(statement.expression);
          if(expressionType(condition)!=="boolean")return fail(statement);
          const outer=new Map(locals);
          const rest=()=>{
            const inner=new Map(locals);
            locals.clear();
            for(const [name,value] of outer)locals.set(name,value);
            try{return block(statements.slice(index+1),fallback);}
            finally{locals.clear();for(const [name,value] of inner)locals.set(name,value);}
          };
          const branch=(value:ts.Statement)=>block(ts.isBlock(value)?value.statements:[value],rest);
          const yes=branch(statement.thenStatement),no=statement.elseStatement?branch(statement.elseStatement):rest();
          if(expressionType(yes)!==expressionType(no))return fail(statement);
          return {condition,yes,no};
        }
        return fail(statement);
      }
      return fallback?fallback():fail(body);
    } finally {
      locals.clear();
      for(const [name,value] of saved)locals.set(name,value);
    }
  }
  const parsed = ts.isBlock(body)?block(body.statements):lower(body);
  if (expressionType(parsed) !== expected) return fail(body);
  return parsed;
}
