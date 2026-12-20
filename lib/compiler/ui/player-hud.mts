import ts from "typescript";
import { uiModule } from "../../project/preview-syntax.mts";

/**
 * Split a player's render body into a gameplay reader and a pure renderer.
 * Keep the two functions in the same lexical module so imported helpers work.
 * Preview/build only sees sample values, never the live player or script effects.
 */
export function lowerPlayerHuds(path: string, code: string) {
  if (!code.includes(uiModule) || (!code.includes("definePlayerHud") && !code.includes("import *")))
    return code;
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true);
  const names = new Set<string>(),
    namespaces = new Set<string>();
  for (const stmt of file.statements) {
    if (
      !ts.isImportDeclaration(stmt) ||
      !ts.isStringLiteral(stmt.moduleSpecifier) ||
      stmt.moduleSpecifier.text !== uiModule
    )
      continue;
    const bindings = stmt.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    else if (bindings)
      for (const imp of bindings.elements)
        if ((imp.propertyName ?? imp.name).text === "definePlayerHud") names.add(imp.name.text);
  }
  const replacements: { start: number; end: number; text: string }[] = [];
  function split(node: ts.CallExpression) {
    const options = node.arguments[0];
    function fail(message: string): never {
      throw Error(
        path +
          ":" +
          (file.getLineAndCharacterOfPosition(node.getStart()).line + 1) +
          " definePlayerHud: " +
          message,
      );
    }
    if (!options || !ts.isObjectLiteralExpression(options))
      return fail("expected an options object");
    const prop = options.properties.find((p) => p.name?.getText(file) === "render");
    const fn = prop && ts.isPropertyAssignment(prop) ? prop.initializer : prop;
    if (
      !fn ||
      !(ts.isMethodDeclaration(fn) || ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ||
      !fn.body
    )
      return fail("use render(player) { ... } or an inline arrow");
    const arg = fn.parameters[0]?.name;
    if (arg && !ts.isIdentifier(arg)) return fail("give the player parameter a name");
    const player = arg?.getText(file) ?? "__player";
    const preview = options.properties.find((p) => p.name?.getText(file) === "preview");
    const samples = new Map<string, string>();
    if (
      preview &&
      ts.isPropertyAssignment(preview) &&
      ts.isObjectLiteralExpression(preview.initializer)
    )
      for (const entry of preview.initializer.properties)
        if (ts.isPropertyAssignment(entry))
          samples.set(entry.name.getText(file), entry.initializer.getText(file));
    const locals = new Set<string>();
    function localReference(expr: ts.Node): boolean {
      return ts.isIdentifier(expr)
        ? locals.has(expr.text) &&
            !(ts.isPropertyAccessExpression(expr.parent) && expr.parent.name === expr)
        : !!ts.forEachChild(expr, (ch) => localReference(ch) || undefined);
    }
    function playerExpression(expr: ts.Expression): boolean {
      if (
        ts.isParenthesizedExpression(expr) ||
        ts.isNonNullExpression(expr) ||
        ts.isAsExpression(expr)
      )
        return playerExpression(expr.expression);
      if (ts.isBinaryExpression(expr))
        return (
          (!usesPlayer(expr.left) || playerExpression(expr.left)) &&
          (!usesPlayer(expr.right) || playerExpression(expr.right))
        );
      if (ts.isCallExpression(expr))
        return (
          (ts.isPropertyAccessExpression(expr.expression) &&
            expr.expression.expression.getText(file) === "Math" &&
            expr.arguments.every((a) => !usesPlayer(a) || playerExpression(a))) ||
          playerExpression(expr.expression) ||
          expr.arguments.some((a) => ts.isIdentifier(a) && a.text === player)
        );
      if (ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr))
        return playerExpression(expr.expression);
      return ts.isIdentifier(expr) && expr.text === player;
    }
    const reads: string[] = [],
      defaults: string[] = [],
      fields: string[] = [];
    const edits: typeof replacements = [];
    const body = fn.body,
      start = body.getStart(file);
    function edit(n: ts.Node, text: string) {
      edits.push({ start: n.getStart(file) - start, end: n.end - start, text });
    }
    function read(name: string, expr: ts.Expression) {
      if (fields.includes(name)) fail("duplicate input " + name);
      if (name === player || name === "__proto__") fail("invalid input name " + name);
      let initial = samples.get(name);
      if (
        !initial &&
        ts.isBinaryExpression(expr) &&
        expr.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
        (ts.isLiteralExpression(expr.right) ||
          [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(expr.right.kind))
      )
        initial = expr.right.getText(file);
      fields.push(name);
      defaults.push(name + ": " + (initial ?? "0"));
      reads.push("const " + name + " = " + expr.getText(file) + ";");
    }
    function usesPlayer(n: ts.Node): boolean {
      return ts.isIdentifier(n)
        ? n.text === player && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)
        : !!ts.forEachChild(n, (ch) => usesPlayer(ch) || undefined);
    }
    function visit(n: ts.Node) {
      if (ts.isFunctionLike(n) && n.parameters.some((p) => p.name.getText(file) === player)) return;
      if (
        ts.isVariableStatement(n) &&
        n.parent === body &&
        n.declarationList.declarations.length === 1 &&
        n.declarationList.flags & ts.NodeFlags.Const
      ) {
        const d = n.declarationList.declarations[0];
        if (
          ts.isIdentifier(d.name) &&
          d.initializer &&
          usesPlayer(d.initializer) &&
          !localReference(d.initializer)
        ) {
          // A read is an ordinary TS expression. Keep component calls in the render tree.
          const expr = d.initializer;
          if (playerExpression(expr)) {
            read(d.name.text, expr);
            edit(n, "");
            return;
          }
        }
        if (ts.isIdentifier(d.name)) locals.add(d.name.text);
      }
      if (
        ts.isIdentifier(n) &&
        n.text === player &&
        !(
          (ts.isPropertyAccessExpression(n.parent) || ts.isPropertyAssignment(n.parent)) &&
          n.parent.name === n
        )
      ) {
        let expr: ts.Expression = n;
        while (
          (ts.isPropertyAccessExpression(expr.parent) ||
            ts.isElementAccessExpression(expr.parent) ||
            ts.isCallExpression(expr.parent)) &&
          expr.parent.expression === expr
        )
          expr = expr.parent;
        if (expr === n) fail("read player data into a const before passing it to a helper");
        if (ts.isCallExpression(expr))
          fail("put gameplay calls in a top-level const, or keep the whole condition in a helper called with the player");
        if (localReference(expr))
          fail("a player read depends on a UI local, move its arguments into a gameplay helper");
        const field = "__input" + fields.length;
        read(field, expr);
        edit(expr, field);
        return;
      }
      ts.forEachChild(n, visit);
    }
    visit(body);
    for (const name of samples.keys())
      if (!fields.includes(name)) fail("unknown preview input " + name);
    let render = body.getText(file);
    for (const e of edits.reverse())
      render = render.slice(0, e.start) + e.text + render.slice(e.end);
    const properties = options.properties
      .filter((p) => p !== prop && p !== preview)
      .map((p) => p.getText(file));
    properties.push(
      "state: {" + defaults.join(",") + "}",
      "read: (" + player + ") => {" + reads.join("\n") + "return {" + fields.join(",") + "};}",
      "render: ({" + fields.join(",") + "}) => " + render,
    );
    replacements.push({
      start: options.getStart(file),
      end: options.end,
      text: "{" + properties.join(",\n") + "}",
    });
  }
  function walk(n: ts.Node) {
    if (ts.isCallExpression(n)) {
      const c = n.expression;
      if (
        ts.isIdentifier(c)
          ? names.has(c.text)
          : ts.isPropertyAccessExpression(c) &&
            ts.isIdentifier(c.expression) &&
            namespaces.has(c.expression.text) &&
            c.name.text === "definePlayerHud"
      )
        return split(n);
    }
    ts.forEachChild(n, walk);
  }
  walk(file);
  for (const e of replacements.reverse())
    code = code.slice(0, e.start) + e.text + code.slice(e.end);
  return code;
}
