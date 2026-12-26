import ts from "typescript";
import type { BiomeFilter } from "../../sdk/worldgen/vanilla.mts";

export type BiomeCondition = { property: string; negate: boolean }
  | { all: BiomeCondition[] } | { any: BiomeCondition[] };

/** Parse only boolean expressions on the biome parameter. Never execute project code. */
export function parseBiomePredicate(predicate: BiomeFilter): BiomeCondition {
  const source = ts.createSourceFile("biome.ts", String(predicate), ts.ScriptTarget.Latest, true);
  const [statement] = source.statements;
  if (source.statements.length !== 1 || !ts.isExpressionStatement(statement) ||
      !ts.isArrowFunction(statement.expression) || statement.expression.parameters.length !== 1 ||
      !ts.isIdentifier(statement.expression.parameters[0].name)) {
    throw Error("Expected a biome predicate: biome => biome.forest && !biome.frozen");
  }
  const parameter = statement.expression.parameters[0].name.text;
  function lower(node: ts.Node, negate = false): BiomeCondition {
    if (ts.isParenthesizedExpression(node)) return lower(node.expression, negate);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken)
      return lower(node.operand, !negate);
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken) {
        const all = (op === ts.SyntaxKind.AmpersandAmpersandToken) !== negate;
        const parts = [lower(node.left, negate), lower(node.right, negate)];
        return all ? { all: parts.flatMap(part => "all" in part ? part.all : [part]) }
          : { any: parts.flatMap(part => "any" in part ? part.any : [part]) };
      }
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === parameter) {
      return { property: node.name.text, negate };
    }
    throw Error("Unsupported biome condition: " + node.getText(source));
  }
  return lower(statement.expression.body);
}
