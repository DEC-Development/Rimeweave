import ts from "typescript";
import { uiModule } from "../../project/preview-syntax.mts";

// Native HUD layouts have stable slots. A pure visual branch can occupy two
// slots with complementary visibility. Never evaluate gameplay calls eagerly.
export function lowerUiBranches(path: string, code: string) {
  if (
    !code.includes(uiModule) ||
    (!code.includes("component") && !code.includes("definePlayerHud"))
  )
    return code;
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true);
  const direct = new Map<string, string>(),
    spaces = new Set<string>();
  for (const s of file.statements) {
    if (
      !ts.isImportDeclaration(s) ||
      !ts.isStringLiteral(s.moduleSpecifier) ||
      s.moduleSpecifier.text !== uiModule
    )
      continue;
    const imports = s.importClause?.namedBindings;
    if (imports && ts.isNamespaceImport(imports)) spaces.add(imports.name.text);
    else if (imports)
      for (const entry of imports.elements)
        direct.set(entry.name.text, (entry.propertyName ?? entry.name).text);
  }
  function factory(call: ts.CallExpression) {
    const c = call.expression;
    if (ts.isIdentifier(c)) return direct.get(c.text);
    if (
      ts.isPropertyAccessExpression(c) &&
      ts.isIdentifier(c.expression) &&
      spaces.has(c.expression.text)
    )
      return c.name.text;
  }
  const views = new Set([
    "Text",
    "Image",
    "Rect",
    "Stack",
    "Column",
    "Row",
    "At",
    "Progress",
    "Clip",
    "Opacity",
  ]);
  function pure(n: ts.Node): boolean {
    if (ts.isCallExpression(n)) return views.has(factory(n) ?? "") && n.arguments.every(pure);
    if (ts.isObjectLiteralExpression(n))
      return n.properties.every(
        (p) =>
          (ts.isPropertyAssignment(p) &&
            !ts.isComputedPropertyName(p.name) &&
            pure(p.initializer)) ||
          ts.isShorthandPropertyAssignment(p),
      );
    if (ts.isArrayLiteralExpression(n)) return n.elements.every(pure);
    return (
      ts.isIdentifier(n) ||
      ts.isLiteralExpression(n) ||
      n.kind === ts.SyntaxKind.TrueKeyword ||
      n.kind === ts.SyntaxKind.FalseKeyword
    );
  }
  function view(n: ts.Expression | undefined): n is ts.CallExpression {
    return !!n && ts.isCallExpression(n) && pure(n);
  }
  function returned(n: ts.Statement | undefined) {
    if (n && ts.isBlock(n) && n.statements.length === 1) n = n.statements[0];
    return n && ts.isReturnStatement(n) ? n.expression : undefined;
  }
  let alias = "__rwWhen";
  while (code.includes(alias)) alias += "_";
  const edits: { start: number; end: number; text: string }[] = [];
  function branch(n: ts.Node) {
    if (ts.isFunctionLike(n)) return;
    if (ts.isConditionalExpression(n) && view(n.whenTrue) && view(n.whenFalse)) {
      edits.push({
        start: n.getStart(file),
        end: n.end,
        text: `${alias}(${n.condition.getText(file)},${n.whenTrue.getText(file)},${n.whenFalse.getText(file)})`,
      });
      return;
    }
    if (ts.isIfStatement(n) && ts.isBlock(n.parent)) {
      const next = n.elseStatement ?? n.parent.statements[n.parent.statements.indexOf(n) + 1];
      const yes = returned(n.thenStatement),
        no = returned(next);
      if (view(yes) && view(no)) {
        edits.push({
          start: n.getStart(file),
          end: next.end,
          text: `return ${alias}(${n.expression.getText(file)},${yes.getText(file)},${no.getText(file)});`,
        });
        return;
      }
    }
    ts.forEachChild(n, branch);
  }
  function visit(n: ts.Node) {
    if (ts.isCallExpression(n)) {
      const kind = factory(n),
        arg = n.arguments[0];
      if (kind === "component" && arg && (ts.isFunctionExpression(arg) || ts.isArrowFunction(arg)))
        return branch(arg.body);
      if (kind === "definePlayerHud" && arg && ts.isObjectLiteralExpression(arg)) {
        for (const prop of arg.properties)
          if (prop.name?.getText(file) === "render") {
            const fn = ts.isPropertyAssignment(prop) ? prop.initializer : prop;
            if (
              (ts.isMethodDeclaration(fn) ||
                ts.isFunctionExpression(fn) ||
                ts.isArrowFunction(fn)) &&
              fn.body
            )
              branch(fn.body);
          }
        return;
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(file);
  if (!edits.length) return code;
  for (const e of edits.reverse()) code = code.slice(0, e.start) + e.text + code.slice(e.end);
  return code + "\nimport {When as " + alias + "} from " + JSON.stringify(uiModule) + ";\n";
}
