import ts from "typescript";

const K = ts.SyntaxKind;

function parse(code: string) {
  return ts.createSourceFile("bundle.js", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
}

// esbuild lowers async functions to generator calls. Lower only those generators
// with TypeScript so unrelated SDK getters, lexical bindings and classes stay intact.
export function lowerSuspensions(code: string) {
  const input = parse(code);
  const generators: (ts.FunctionExpression | ts.FunctionDeclaration | ts.MethodDeclaration)[] = [];
  function visit(n: ts.Node) {
    if (
      (ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) &&
      n.asteriskToken
    ) {
      generators.push(n);
      return;
    }
    ts.forEachChild(n, visit);
  }
  visit(input);
  if (!generators.length) return input;
  const declarations = generators.map((g, i) => {
    const text = ts.isMethodDeclaration(g)
      ? `function*(${g.parameters.map((p) => p.getText()).join(",")})${g.body!.getText()}`
      : g.getText();
    return `var __rwSuspend${i} = (${text});`;
  });
  const lowered = parse(
    ts.transpileModule(declarations.join("\n"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES5,
        downlevelIteration: true,
        removeComments: true,
      },
    }).outputText,
  );
  const split = lowered.statements.length - generators.length;
  const result = lowered.statements.slice(0, split).map((s) => s.getText());
  let offset = 0;
  generators.forEach((g, i) => {
    const statement = lowered.statements[split + i];
    if (!ts.isVariableStatement(statement)) throw Error("Invalid generator transform");
    const d = statement.declarationList.declarations[0];
    if (d.name.getText() !== `__rwSuspend${i}` || !d.initializer)
      throw Error("Missing generator body");
    let value = d.initializer;
    while (ts.isParenthesizedExpression(value)) value = value.expression;
    if (!ts.isFunctionExpression(value)) throw Error("Expected a lowered function");
    result.push(code.slice(offset, g.getStart()));
    if (ts.isMethodDeclaration(g))
      result.push(
        `${g.modifiers?.some((m) => m.kind === K.StaticKeyword) ? "static " : ""}${g.name.getText()}(${value.parameters.map((p) => p.getText()).join(",")})${value.body.getText()}`,
      );
    else result.push(value.getText());
    offset = g.end;
  });
  result.push(code.slice(offset));
  return parse(result.join(""));
}
