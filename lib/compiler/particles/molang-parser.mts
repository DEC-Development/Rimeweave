import { functions, number, type Expression } from "./expression.mts";

const precedence: Record<string, number> = {
  "??": 1,
  "||": 2,
  "&&": 3,
  "==": 4,
  "!=": 4,
  "<": 5,
  "<=": 5,
  ">": 5,
  ">=": 5,
  "+": 6,
  "-": 6,
  "*": 7,
  "/": 7,
  "%": 7,
};

/** Import legacy Snowstorm/Molang expressions into the neutral particle expression tree. */
export interface MolangBindings {
  reference?(name: string): Expression | undefined;
  call?(name: string, args: Expression[]): Expression | undefined;
  literal?(value: string): Expression;
}
export function parseMolang(source: string, bindings?: MolangBindings): Expression {
  const lexer =
    /\s*((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|'[^'\r\n]*'|[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*|\?\?|\|\||&&|==|!=|<=|>=|[()+*/%!?<>:;,\-])/giy;
  let position = 0;
  const tokens: string[] = [];
  while (position < source.length) {
    if (!source.slice(position).trim()) break;
    lexer.lastIndex = position;
    const token = lexer.exec(source);
    if (!token) throw Error("Unsupported Molang expression near " + source.slice(position));
    tokens.push(token[1].startsWith("'") ? token[1] : token[1].toLowerCase());
    position = lexer.lastIndex;
  }
  let index = 0;
  const peek = () => tokens[index];
  function expect(token: string) {
    if (tokens[index++] !== token) throw Error("Expected '" + token + "' in Molang expression");
  }
  function reference(name: string): Expression {
    const bound = bindings?.reference?.(name);
    if (bound) return bound;
    if (/^(v|variable)\.particle_random_[1-4]$/.test(name))
      return { kind: "particle", field: `random${name.at(-1) as "1" | "2" | "3" | "4"}` };
    if (/^(v|variable)\.particle_age$/.test(name)) return { kind: "particle", field: "age" };
    if (/^(v|variable)\.particle_lifetime$/.test(name))
      return { kind: "particle", field: "lifetime" };
    if (/^(q|query)\.frame_alpha$/.test(name)) return { kind: "particle", field: "frame" };
    if (/^(v|variable)\.[a-z_][a-z0-9_]*$/.test(name))
      return { kind: "variable", name: name.split(".")[1] };
    throw Error("Unsupported Molang reference: " + name);
  }
  function primary(): Expression {
    const token = tokens[index++];
    if (!token) throw Error("Incomplete Molang expression");
    if (token.startsWith("'")) {
      if (!bindings?.literal) throw Error("Unsupported Molang string");
      return bindings.literal(token.slice(1,-1));
    }
    if (["+", "-", "!"].includes(token))
      return { kind: "unary", operator: token, operand: primary() };
    if (token === "(") {
      const expression = conditional();
      expect(")");
      return { kind: "group", expression };
    }
    if (/^(?:\d|\.)/.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw Error("Non-finite Molang constant");
      return number(value);
    }
    if (/^[a-z_]/.test(token)) {
      if (peek() !== "(") return reference(token);
      index++;
      const args: Expression[] = [];
      if (peek() !== ")") {
        args.push(conditional());
        while (peek() === ",") {
          index++;
          args.push(conditional());
        }
      }
      expect(")");
      const bound = bindings?.call?.(token,args);
      if (bound) return bound;
      const name = token.slice(5);
      const functionName = name==="ln"?"log":["sin","cos","acos","asin","atan","atan2"].includes(name)?name+"Degrees":name;
      if (!token.startsWith("math.") || functions[functionName] !== args.length)
        throw Error("Unsupported Molang function: " + token);
      return {
        kind: "call",
        name: functionName,
        args,
      };
    }
    throw Error("Unsupported Molang token: " + token);
  }
  function binary(minimum: number): Expression {
    let left = primary();
    while ((precedence[peek()] ?? 0) >= minimum) {
      const operator = tokens[index++],
        right = binary(precedence[operator] + 1);
      if (operator === "??") {
        if (left.kind !== "variable") throw Error("Molang fallback requires an external variable");
        left = { ...left, fallback: right };
      } else left = { kind: "binary", operator, left, right };
    }
    return left;
  }
  function conditional(): Expression {
    const condition = binary(1);
    if (peek() !== "?") return condition;
    index++;
    const yes = conditional();
    expect(":");
    return { kind: "conditional", condition, yes, no: conditional() };
  }
  const expression = conditional();
  if (peek() === ";") index++;
  if (index !== tokens.length) throw Error("Expected a single Molang expression: " + source);
  return expression;
}
