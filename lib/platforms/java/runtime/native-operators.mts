import ts from "typescript";
import type { NativeEmitter } from "./native-emitter.mts";

export function createOperators({ locals, unsupported }: NativeEmitter) {
  function binary(a: string, op: string, b: string, n: ts.Node): string {
    switch (op) {
      case "+":
        return `addValues(${a},${b})`;
      case "-":
      case "*":
      case "/":
        return `${a}.num()${op}${b}.num()`;
      case "%":
      case "**":
        return `std::${op === "%" ? "fmod" : "pow"}(${a}.num(),${b}.num())`;
      case "===":
      case "!==":
        return `${op === "!==" ? "!" : ""}eq(${a},${b})`;
      case "==":
      case "!=":
        return `${op === "!=" ? "!" : ""}looseEq(${a},${b})`;
      case "<":
      case ">":
      case "<=":
      case ">=":
        return `(${a}.isString()&&${b}.isString()?${a}.text${op}${b}.text:${a}.num()${op}${b}.num())`;
      case "&":
      case "|":
      case "^":
        return `bits(${a})${op}bits(${b})`;
      case "<<":
      case ">>":
      case ">>>":
        return `(${op === ">>>" ? "uint32_t" : "int32_t"}(bits(${a}))${op === ">>>" ? ">>" : op}(bits(${b})&31))`;
      case "in":
        return `hasKey(${b},${a})`;
      case "instanceof":
        return `instanceOf(${a},${b})`;
      default:
        return unsupported(n);
    }
  }
  // Only fuse pure numeric trees. Other expressions must retain evaluation
  // order, getters, string concatenation and coercion at the dynamic boundary.
  function arithmetic(n: ts.Expression): string | undefined {
    if (ts.isNumericLiteral(n))
      return Number.isFinite(+n.text) ? Number(n.text).toExponential() : undefined;
    if (ts.isIdentifier(n) && locals.numeric(n)) return locals.name(n);
    if (ts.isParenthesizedExpression(n)) return arithmetic(n.expression);
    if (!ts.isBinaryExpression(n)) return;
    const op = n.operatorToken.getText();
    if (!["+", "-", "*", "/", "%"].includes(op)) return;
    const a = arithmetic(n.left),
      b = arithmetic(n.right);
    if (!a || !b) return;
    if (op === "%") return `std::fmod(${a},${b})`;
    return `(${a}${op}${b})`;
  }

  return { binary, arithmetic };
}
