/** Target-independent numeric expressions used by the particle compiler. */
export type Expression =
  | { kind: "number"; value: number }
  | {
      kind: "particle";
      field: "age" | "lifetime" | "frame" | "random1" | "random2" | "random3" | "random4";
    }
  | { kind: "variable"; name: string; fallback?: Expression }
  | { kind: "group"; expression: Expression }
  | { kind: "unary"; operator: string; operand: Expression }
  | { kind: "binary"; operator: string; left: Expression; right: Expression }
  | { kind: "conditional"; condition: Expression; yes: Expression; no: Expression }
  | { kind: "call"; name: string; args: Expression[] };

export const number = (value: number): Expression => ({ kind: "number", value });

export const functions: Readonly<Record<string, number>> = {
  abs: 1,
  sqrt: 1,
  floor: 1,
  ceil: 1,
  round: 1,
  sin: 1,
  cos: 1,
  sinDegrees: 1,
  cosDegrees: 1,
  pow: 2,
  min: 2,
  max: 2,
  random: 2,
  clamp: 3,
  lerp: 3,
  mod: 2,
};

/** The Bedrock backend is the only backend which emits Molang syntax. */
export function emitMolang(node: Expression): string {
  switch (node.kind) {
    case "number":
      return String(node.value);
    case "particle": {
      if (node.field === "frame") return "query.frame_alpha";
      if (node.field.startsWith("random")) return `variable.particle_random_${node.field.at(-1)}`;
      return `variable.particle_${node.field}`;
    }
    case "variable":
      return node.fallback
        ? `(variable.${node.name} ?? ${emitMolang(node.fallback)})`
        : `variable.${node.name}`;
    case "group":
      return `(${emitMolang(node.expression)})`;
    case "unary":
      return `(${node.operator}${emitMolang(node.operand)})`;
    case "binary": {
      const a = emitMolang(node.left),
        b = emitMolang(node.right);
      if (node.operator === "%") return `math.mod(${a},${b})`;
      return `(${a} ${node.operator} ${b})`;
    }
    case "conditional":
      return `(${emitMolang(node.condition)} ? ${emitMolang(node.yes)} : ${emitMolang(node.no)})`;
    case "call": {
      const args = node.args.map(emitMolang);
      if (node.name === "sin" || node.name === "cos")
        return `math.${node.name}((${args[0]}) * ${180 / Math.PI})`;
      const name =
        node.name === "sinDegrees" ? "sin" : node.name === "cosDegrees" ? "cos" : node.name;
      return `math.${name}(${args.join(",")})`;
    }
  }
}

/** The Java backend consumes the same tree directly. */
export function emitJava(node: Expression): string {
  switch (node.kind) {
    case "number":
      return `(${node.value}d)`;
    case "particle":
      return node.field.startsWith("random")
        ? `p.randoms[${Number(node.field.at(-1)) - 1}]`
        : `p.${node.field}`;
    case "variable":
      return `p.variable(${JSON.stringify(node.name)},${node.fallback ? emitJava(node.fallback) : "0d"})`;
    case "group":
      return `(${emitJava(node.expression)})`;
    case "unary": {
      const operand = emitJava(node.operand);
      if (node.operator === "+") return operand;
      if (node.operator === "-") return `(-${operand})`;
      return `(${operand}==0?1d:0d)`;
    }
    case "binary": {
      const a = emitJava(node.left),
        b = emitJava(node.right),
        op = node.operator;
      if (["+", "-", "*", "/", "%"].includes(op)) return `(${a}${op}${b})`;
      if (["<", "<=", ">", ">=", "==", "!="].includes(op)) return `((${a}${op}${b})?1d:0d)`;
      return `((${a}!=0${op}${b}!=0)?1d:0d)`;
    }
    case "conditional":
      return `(${emitJava(node.condition)}!=0?${emitJava(node.yes)}:${emitJava(node.no)})`;
    case "call": {
      const args = node.args.map(emitJava),
        name = node.name;
      if (name === "random") return `p.random(${args.join(",")})`;
      if (name === "mod") return `(${args[0]}%${args[1]})`;
      if (name === "clamp") return `Math.max(${args[1]},Math.min(${args[2]},${args[0]}))`;
      if (name === "lerp") return `(${args[0]}+(${args[1]}-${args[0]})*${args[2]})`;
      if (name === "sinDegrees" || name === "cosDegrees")
        return `Math.${name.slice(0, 3)}(Math.toRadians(${args[0]}))`;
      return `(double)Math.${name}(${args.join(",")})`;
    }
  }
}

/** A node embedded in the declarative resource document before target lowering. */
const compiledExpressionTag = Symbol("particle-expression");
export interface CompiledExpression {
  readonly $expression: Expression;
  readonly [compiledExpressionTag]: true;
}
export function compiledExpression(expression: Expression): CompiledExpression {
  return { $expression: expression, [compiledExpressionTag]: true };
}
export function isCompiledExpression(value: unknown): value is CompiledExpression {
  return !!value && typeof value === "object" && compiledExpressionTag in value;
}
