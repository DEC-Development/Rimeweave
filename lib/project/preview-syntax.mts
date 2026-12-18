import type TypeScript from "typescript";

export const uiModule = "@dec-development/rimeweave/ui";

export function previewFunctions(ts: typeof TypeScript, file: TypeScript.SourceFile) {
  const direct = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of file.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== uiModule ||
      statement.importClause?.isTypeOnly
    )
      continue;
    const imports = statement.importClause?.namedBindings;
    if (imports && ts.isNamespaceImport(imports)) namespaces.add(imports.name.text);
    if (imports && ts.isNamedImports(imports)) {
      for (const item of imports.elements)
        if (!item.isTypeOnly && (item.propertyName ?? item.name).text === "Preview")
          direct.add(item.name.text);
    }
  }
  const result: { node: TypeScript.FunctionDeclaration; decorator: TypeScript.Decorator }[] = [];
  for (const node of file.statements) {
    if (!ts.isFunctionDeclaration(node) || !node.name || !node.body) continue;
    for (const decorator of node.modifiers ?? []) {
      if (!ts.isDecorator(decorator)) continue;
      const expr = decorator.expression;
      if (
        (ts.isIdentifier(expr) && direct.has(expr.text)) ||
        (ts.isPropertyAccessExpression(expr) &&
          ts.isIdentifier(expr.expression) &&
          namespaces.has(expr.expression.text) &&
          expr.name.text === "Preview")
      )
        result.push({ node, decorator });
    }
  }
  return result;
}

/** Keep every source position intact when erasing the compile-time annotation. */
export function stripPreviewFunctions(
  ts: typeof TypeScript,
  path: string,
  code: string,
  keepReference = false,
): string {
  if (!code.includes(uiModule)) return code;
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true);
  const previews = previewFunctions(ts, file);
  for (const { decorator } of previews.reverse()) {
    const start = decorator.getStart(file);
    const annotation = code.slice(start, decorator.end);
    const replacement = keepReference
      ? annotation.slice(1) + ";"
      : annotation.replace(/[^\r\n]/g, " ");
    code = code.slice(0, start) + replacement + code.slice(decorator.end);
  }
  return code;
}
