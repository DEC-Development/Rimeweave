import ts from "typescript";
import type { BiomeFilter } from "../../../sdk/worldgen/vanilla.mts";

type Filter = { test: "has_biome_tag"; operator: "==" | "!="; value: string }
  | { any_of: Filter[] } | { all_of: Filter[] };

/** Compile the predicate without executing the project's code. */
export function biomeFilters(predicate: BiomeFilter): Filter[] {
  const source = ts.createSourceFile("biome.ts", String(predicate), ts.ScriptTarget.Latest, true);
  const [statement] = source.statements;
  if (source.statements.length !== 1 || !ts.isExpressionStatement(statement) ||
      !ts.isArrowFunction(statement.expression) || statement.expression.parameters.length !== 1 ||
      !ts.isIdentifier(statement.expression.parameters[0].name)) {
    throw Error("Expected a biome predicate: biome => biome.forest && !biome.frozen");
  }
  const parameter = statement.expression.parameters[0].name.text;
  function lower(node: ts.Node, negate = false): Filter {
    if (ts.isParenthesizedExpression(node)) return lower(node.expression, negate);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken)
      return lower(node.operand, !negate);
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken) {
        const all = (op === ts.SyntaxKind.AmpersandAmpersandToken) !== negate;
        const parts = [lower(node.left, negate), lower(node.right, negate)];
        return all ? { all_of: parts.flatMap(part => "all_of" in part ? part.all_of : [part]) }
          : { any_of: parts.flatMap(part => "any_of" in part ? part.any_of : [part]) };
      }
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === parameter) {
      const property = node.name.text;
      const tag = (value: string): Filter => ({ test: "has_biome_tag", operator: negate ? "!=" : "==", value });
      if (property === "overworld") {
        const variants = [tag("overworld"), tag("overworld_generation")];
        return negate ? { all_of: variants } : { any_of: variants };
      }
      return tag(property === "end" ? "the_end" : property.replace(/[A-Z]/g, c => "_" + c.toLowerCase()));
    }
    throw Error("Unsupported biome condition: " + node.getText(source));
  }
  const result = lower(statement.expression.body);
  return "all_of" in result ? result.all_of : [result];
}
