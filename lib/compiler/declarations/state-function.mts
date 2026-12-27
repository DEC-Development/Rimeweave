import ts from "typescript";
export type Evaluate = (node: ts.Expression, locals: ReadonlyMap<string, unknown>) => unknown;

/** Interpret a finite view using the declaration evaluator. Never invoke user scripts. */
export function stateFunction(node: ts.Node | undefined, evaluate: Evaluate, id: string) {
  if (
    !node ||
    !(
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isFunctionDeclaration(node)
    ) ||
    !node.body ||
    node.parameters.some((p) => !ts.isIdentifier(p.name) || p.initializer || p.dotDotDotToken)
  )
    throw Error("Expected a block state expression for " + id);
  const names = node.parameters.map((p) => (p.name as ts.Identifier).text);
  const body = node.body;
  return (args: readonly unknown[]) => {
    const locals = new Map(names.map((name, i) => [name, args[i]]));
    if (!ts.isBlock(body)) return evaluate(body, locals);
    const fallthrough = Symbol();
    function execute(statements: readonly ts.Statement[], locals: Map<string, unknown>): unknown {
      for (const statement of statements) {
        if (ts.isIfStatement(statement)) {
          const branch = evaluate(statement.expression, locals)
            ? statement.thenStatement
            : statement.elseStatement;
          if (!branch) continue;
          const result = execute(
            ts.isBlock(branch) ? branch.statements : [branch],
            new Map(locals),
          );
          if (result !== fallthrough) return result;
          continue;
        }
        if (ts.isReturnStatement(statement) && statement.expression)
          return evaluate(statement.expression, locals);
        if (
          !ts.isVariableStatement(statement) ||
          !(statement.declarationList.flags & ts.NodeFlags.Const)
        )
          throw Error(
            `Block ${id} expects const, if or return near ${statement.getText().slice(0, 90)}`,
          );
        for (const declaration of statement.declarationList.declarations) {
          if (!declaration.initializer) throw Error("Missing block view initializer: " + id);
          const value = evaluate(declaration.initializer, locals);
          if (ts.isIdentifier(declaration.name)) locals.set(declaration.name.text, value);
          else if (ts.isArrayBindingPattern(declaration.name) && Array.isArray(value)) {
            declaration.name.elements.forEach((element, index) => {
              if (ts.isOmittedExpression(element)) return;
              if (!ts.isIdentifier(element.name) || element.initializer || element.dotDotDotToken)
                throw Error("Expected simple array binding in " + id);
              locals.set(element.name.text, value[index]);
            });
          } else throw Error("Unsupported block view binding: " + id);
        }
      }
      return fallthrough;
    }
    const value = execute(body.statements, locals);
    if (value === fallthrough) throw Error("Missing block view result: " + id);
    return value;
  };
}
