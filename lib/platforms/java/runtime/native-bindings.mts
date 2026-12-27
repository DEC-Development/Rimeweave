import ts from "typescript";

const K = ts.SyntaxKind;

// Resolve by declaration identity, not spelling. A nested function accessing a
// binding forces heap storage, including reads through shorthand properties.
export function localBindings(root: ts.SourceFile) {
  const options: ts.CompilerOptions = {
    noLib: true,
    noResolve: true,
    allowJs: true,
    types: [],
    target: ts.ScriptTarget.Latest,
  };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = () => root;
  const checker = ts.createProgram([root.fileName], options, host).getTypeChecker();
  const refs = new Map<ts.Identifier, ts.NamedDeclaration>();
  const captured = new Set<ts.Declaration>();
  const writes = new Map<ts.Declaration, ts.Expression[]>();
  const owner = (n: ts.Node) => ts.findAncestor(n.parent, ts.isFunctionLike);
  const needsThis = new Set<ts.Node>(),
    needsArguments = new Set<ts.Node>();
  function walk(n: ts.Node) {
    if (n.kind === K.ThisKeyword) {
      const method = ts.findAncestor(
        n.parent,
        (x) => ts.isFunctionLike(x) && !ts.isArrowFunction(x),
      );
      if (method) needsThis.add(method);
    }
    if (ts.isIdentifier(n)) {
      const parent = n.parent;
      if (n.text === "arguments" && !ts.isPropertyAccessExpression(parent)) {
        const method = ts.findAncestor(
          parent,
          (x) => ts.isFunctionLike(x) && !ts.isArrowFunction(x),
        );
        if (method) needsArguments.add(method);
      }
      const sym = ts.isShorthandPropertyAssignment(parent)
        ? checker.getShorthandAssignmentValueSymbol(parent)
        : checker.getSymbolAtLocation(n);
      const d = sym?.valueDeclaration;
      if (
        d &&
        sym?.declarations?.length === 1 &&
        (ts.isParameter(d) || ts.isVariableDeclaration(d) || ts.isBindingElement(d)) &&
        owner(d)
      ) {
        if (owner(d) !== owner(n) || n.pos < d.pos) captured.add(d);
        refs.set(n, d);
        let lhs: ts.Node = n;
        while (ts.isParenthesizedExpression(lhs.parent)) lhs = lhs.parent;
        const op = lhs.parent;
        if (
          ts.isBinaryExpression(op) &&
          op.left === lhs &&
          op.operatorToken.kind >= K.FirstAssignment &&
          op.operatorToken.kind <= K.LastAssignment
        ) {
          const list = writes.get(d) ?? [];
          list.push(op.right);
          writes.set(d, list);
        } else if (
          ts.isArrayLiteralExpression(op) ||
          ts.isForOfStatement(op) ||
          ts.isForInStatement(op)
        )
          writes.set(d, [n]);
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(root);
  const names = new Map<ts.Declaration, string>(),
    numbers = new Set<ts.Declaration>();
  for (const [node, d] of refs) {
    if (captured.has(d) || d.name !== node) continue;
    if (
      ts.isVariableDeclaration(d) &&
      ts.isVariableDeclarationList(d.parent) &&
      !(d.parent.flags & ts.NodeFlags.BlockScoped)
    )
      continue;
    names.set(d, `l${names.size}`);
  }
  function number(n: ts.Expression): boolean {
    if (ts.isNumericLiteral(n)) return true;
    if (ts.isParenthesizedExpression(n)) return number(n.expression);
    if (ts.isIdentifier(n)) return numbers.has(refs.get(n)!);
    if (ts.isBinaryExpression(n))
      return (
        ["-", "*", "/", "%", "**"].includes(n.operatorToken.getText()) ||
        (n.operatorToken.kind === K.PlusToken && number(n.left) && number(n.right))
      );
    return (
      ts.isPrefixUnaryExpression(n) &&
      [K.MinusToken, K.PlusToken, K.TildeToken].includes(n.operator)
    );
  }
  for (const d of names.keys())
    if (
      ts.isVariableDeclaration(d) &&
      d.initializer &&
      number(d.initializer) &&
      (writes.get(d) ?? []).every(number)
    )
      numbers.add(d);
  return {
    needsThis,
    needsArguments,
    name: (n: ts.Identifier) => names.get(refs.get(n)!),
    numeric: (n: ts.Identifier) => numbers.has(refs.get(n)!),
  };
}
