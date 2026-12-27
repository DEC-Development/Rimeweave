import ts from "typescript";
import type { ModuleSymbols } from "./symbols.mts";
/** Only registrations reached unconditionally at module scope may create resources. */
export function visitDeclarations(
  { source, registration, creativeMethod }: ModuleSymbols,
  evaluate: (node: ts.CallExpression) => unknown,
) {
  function visit(node: ts.Node, conditional: boolean) {
    const registrationKind = ts.isCallExpression(node) ? registration(node.expression) : undefined;
    // A local reference constructed by an event handler identifies an existing object.
    // It does not register one. Still walk its arguments for actual declarations.
    const runtimeReference = conditional && registrationKind?.endsWith("Ref");
    if (
      ts.isCallExpression(node) &&
      !runtimeReference &&
      (registrationKind || creativeMethod(node.expression) === "arrange")
    ) {
      if (conditional)
        throw Error(
          "Resource definitions must be declared in a statically imported module, outside runtime callbacks: " +
            node.getText(source).slice(0, 150),
        );
      evaluate(node);
    }
    // Only the right operand of a short-circuit expression is conditional.
    if (ts.isBinaryExpression(node)) {
      switch (node.operatorToken.kind) {
        case ts.SyntaxKind.AmpersandAmpersandToken:
        case ts.SyntaxKind.BarBarToken:
        case ts.SyntaxKind.QuestionQuestionToken:
        case ts.SyntaxKind.AmpersandAmpersandEqualsToken:
        case ts.SyntaxKind.BarBarEqualsToken:
        case ts.SyntaxKind.QuestionQuestionEqualsToken:
          visit(node.left, conditional);
          visit(node.right, true);
          return;
      }
    }
    const nested =
      conditional ||
      ts.isFunctionLike(node) ||
      ts.isIfStatement(node) ||
      ts.isIterationStatement(node, false) ||
      ts.isConditionalExpression(node) ||
      ts.isSwitchStatement(node);
    ts.forEachChild(node, (child) => visit(child, nested));
  }
  visit(source, false);
}
