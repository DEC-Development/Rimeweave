import ts from "typescript";
import { transformSync } from "esbuild";

// All identifiers, literals and operators are emitted through typed AST nodes.
// Never interpolate source text as C++ tokens.
const quote = (text: string) =>
  '"' +
  Array.from(Buffer.from(text), (b) =>
    b >= 32 && b < 127 && b !== 34 && b !== 92
      ? String.fromCharCode(b)
      : "\\" + b.toString(8).padStart(3, "0"),
  ).join("") +
  '"';
const K = ts.SyntaxKind;
const member = (n: ts.Node): n is ts.PropertyAccessExpression | ts.ElementAccessExpression =>
  ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n);

// Resolve by declaration identity, not spelling. A nested function accessing a
// binding forces heap storage, including reads through shorthand properties.
function localBindings(root: ts.SourceFile) {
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

function parse(code: string) {
  return ts.createSourceFile("bundle.js", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
}

// esbuild lowers async functions to generator calls. Lower only those generators
// with TypeScript so unrelated SDK getters, lexical bindings and classes stay intact.
function lowerSuspensions(code: string) {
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
export function nativeCpp(js: string) {
  const code = transformSync(js, {
    target: "es2019",
    supported: { "async-await": false },
    legalComments: "none",
    charset: "utf8",
  }).code;
  const root = lowerSuspensions(code);
  const locals = localBindings(root);
  let serial = 0,
    env = "global",
    out: string[] = [];
  const functions: string[] = [];
  const id = () => `t${serial++}`;
  const emit = (s: string) => {
    out.push(s);
  };
  const temp = (s: string, type = "V") => {
    const t = id();
    emit(`${type} ${t}=${s};`);
    return t;
  };
  function unsupported(n: ts.Node): never {
    throw Error(
      `Unsupported native syntax ${ts.SyntaxKind[n.kind]} at bundle.js:${root.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${n.getText().slice(0, 100)}`,
    );
  }
  let needsFrame = false;
  function scope(body: () => void) {
    const previous = needsFrame;
    needsFrame = false;
    const outer = env;
    emit("{");
    const start = out.length;
    env = temp(`frame(${outer})`);
    body();
    if (!needsFrame) out[start] = `const V& ${env}=${outer};`;
    needsFrame = previous;
    env = outer;
    emit("}");
  }
  function key(n: ts.PropertyName): string {
    if (ts.isComputedPropertyName(n)) return expr(n.expression);
    if (ts.isPrivateIdentifier(n) || ts.isBigIntLiteral(n)) return unsupported(n);
    return `V(${quote(n.text)})`;
  }
  function access(n: ts.PropertyAccessExpression | ts.ElementAccessExpression) {
    return [
      expr(n.expression),
      ts.isPropertyAccessExpression(n) ? key(n.name) : expr(n.argumentExpression),
    ];
  }
  function bind(n: ts.BindingName, value: string, init?: ts.Expression) {
    const x = temp(value);
    if (init) {
      emit(`if(${x}.isUndefined()){`);
      emit(`${x}=${expr(init)};}`);
    }
    if (ts.isIdentifier(n)) {
      const local = locals.name(n);
      if (local)
        emit(locals.numeric(n) ? `double ${local}=${x}.num();` : `V ${local}=std::move(${x});`);
      else {
        needsFrame = true;
        emit(`bindLocal(${env},${quote(n.text)},${x});`);
      }
      return;
    }
    const excluded: string[] = [];
    n.elements.forEach((el, i) => {
      if (ts.isOmittedExpression(el)) return;
      if (ts.isArrayBindingPattern(n)) {
        bind(
          el.name,
          el.dotDotDotToken ? `tailArgs(items(${x}),${i})` : `get(${x},${i})`,
          el.initializer,
        );
        return;
      }
      if (el.dotDotDotToken) {
        const rest = temp(`merge(obj(),${x})`);
        for (const k of excluded) emit(`eraseKey(${rest},${k});`);
        bind(el.name, rest);
        return;
      }
      const k = el.propertyName
        ? key(el.propertyName)
        : ts.isIdentifier(el.name)
          ? key(el.name)
          : unsupported(el);
      excluded.push(k);
      bind(el.name, `get(${x},${k})`, el.initializer);
    });
  }
  function closure(n: ts.FunctionLikeDeclaration): string {
    if (!n.body || n.asteriskToken || n.modifiers?.some((m) => m.kind === K.AsyncKeyword))
      return unsupported(n);
    const prev = out,
      outer = env,
      name = id();
    out = [];
    env = "local";
    const previous = needsFrame;
    needsFrame = locals.needsThis.has(n) || !!(ts.isFunctionExpression(n) && n.name);
    emit("");
    if (locals.needsArguments.has(n)) {
      needsFrame = true;
      emit('bindLocal(local,"arguments",arr(args));');
    }
    if (locals.needsThis.has(n)) emit('bindLocal(local,"this",self);');
    if (ts.isFunctionExpression(n) && n.name)
      emit(`bindLocal(local,${quote(n.name.text)},fn(${name},parent));`);
    n.parameters.forEach((p, i) =>
      bind(p.name, p.dotDotDotToken ? `tailArgs(args,${i})` : `arg(args,${i})`, p.initializer),
    );
    if (ts.isBlock(n.body)) statements(n.body.statements);
    else emit(`return ${expr(n.body)};`);
    emit("return V();}");
    out[0] = `static V ${name}(V parent,V self,const Args& args){V local=${needsFrame ? "frame(parent)" : "parent"};`;
    needsFrame = previous;
    functions.push(out.join("\n"));
    out = prev;
    env = outer;
    return temp(`fn(${name},${env})`);
  }
  function property(o: string, p: ts.ObjectLiteralElementLike | ts.ClassElement) {
    if (ts.isSpreadAssignment(p)) {
      emit(`merge(${o},${expr(p.expression)});`);
      return;
    }
    if (!p.name) return unsupported(p);
    const k = key(p.name);
    if (ts.isGetAccessorDeclaration(p) || ts.isSetAccessorDeclaration(p)) {
      emit(
        `${o}.p->${ts.isGetAccessorDeclaration(p) ? "getters" : "setters"}[${k}.str()]=${closure(p)};`,
      );
      return;
    }
    const v = ts.isMethodDeclaration(p)
      ? closure(p)
      : ts.isPropertyAssignment(p)
        ? expr(p.initializer)
        : ts.isShorthandPropertyAssignment(p)
          ? expr(p.name)
          : unsupported(p);
    emit(`set(${o},${k},${v});`);
  }
  // A bundled data table can emit tens of thousands of temporaries into one
  // initializer. Keep each batch in a separate native stack frame, capturing
  // its destination and lexical bindings by reference in evaluation order.
  function batches<T>(nodes: readonly T[], emitItem: (item: T) => void) {
    let start = out.length;
    for (const item of nodes) {
      emitItem(item);
      if (out.length - start >= 256) {
        out.splice(start, 0, "[&]() __attribute__((noinline)) {");
        emit("}();");
        start = out.length;
      }
    }
  }
  function argsOf(list: readonly ts.Expression[]) {
    const a = temp("{}", "Args");
    if (list.length > 1) emit(`${a}.reserve(${list.length});`);
    batches(list, (n) => {
      if (ts.isSpreadElement(n)) emit(`spread(${a},${expr(n.expression)});`);
      else emit(`${a}.push_back(${expr(n)});`);
    });
    return a;
  }
  function reference(n: ts.Expression) {
    if (ts.isIdentifier(n)) {
      const local = locals.name(n);
      if (local && locals.numeric(n))
        return { read: `V(${local})`, write: (value: string) => `V(${local}=V(${value}).num())` };
      const v = local ?? `slot(${env},${quote(n.text)})`;
      return { read: v, write: (s: string) => `(${v}=${s})` };
    }
    if (member(n)) {
      const [o, k] = access(n);
      return { read: `get(${o},${k})`, write: (s: string) => `set(${o},${k},${s})` };
    }
    return unsupported(n);
  }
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
  function expr(n: ts.Expression): string {
    if (ts.isParenthesizedExpression(n)) return expr(n.expression);
    if (ts.isBinaryExpression(n)) {
      const raw = arithmetic(n);
      if (raw !== undefined) return temp(`V(${raw})`);
    }
    if (ts.isIdentifier(n)) return temp(locals.name(n) ?? `slot(${env},${quote(n.text)})`);
    if (ts.isNumericLiteral(n)) {
      const value = Number(n.text);
      return `V(${Number.isFinite(value) ? value.toExponential() : "INFINITY"})`;
    }
    if (ts.isStringLiteralLike(n)) return `V(${quote(n.text)})`;
    if (ts.isRegularExpressionLiteral(n)) {
      const end = n.text.lastIndexOf("/");
      return temp(`regexLiteral(${quote(n.text.slice(1, end))},${quote(n.text.slice(end + 1))})`);
    }
    if (ts.isTemplateExpression(n)) {
      const x = temp(quote(n.head.text), "std::string");
      for (const s of n.templateSpans)
        emit(`${x}+=${expr(s.expression)}.str()+${quote(s.literal.text)};`);
      return temp(x);
    }
    if (n.kind === K.TrueKeyword || n.kind === K.FalseKeyword)
      return `V(${n.kind === K.TrueKeyword})`;
    if (n.kind === K.ThisKeyword) return temp(`slot(${env},"this")`);
    if (n.kind === K.NullKeyword) return "V(nullptr)";
    if (ts.isOmittedExpression(n)) return "V()";
    if (ts.isArrayLiteralExpression(n)) return temp(`arr(std::move(${argsOf(n.elements)}))`);
    if (ts.isObjectLiteralExpression(n)) {
      if (
        n.properties.length === 3 &&
        n.properties.every(
          (p, i) =>
            (ts.isShorthandPropertyAssignment(p) || ts.isPropertyAssignment(p)) &&
            ts.isIdentifier(p.name) &&
            p.name.text === "xyz"[i],
        )
      ) {
        const values = n.properties.map((p) =>
          expr(
            ts.isPropertyAssignment(p) ? p.initializer : (p as ts.ShorthandPropertyAssignment).name,
          ),
        );
        return temp(`makeVector(${values.join(",")})`);
      }
      const o = temp("obj()");
      batches(n.properties, (p) => property(o, p));
      return o;
    }
    if (ts.isClassExpression(n)) {
      if (n.heritageClauses) return unsupported(n);
      const outer = env;
      if (n.name) env = temp(`frame(${outer})`);
      const ctor = n.members.find(ts.isConstructorDeclaration),
        f = ctor ? closure(ctor) : temp("fn(emptyCtor)"),
        proto = temp(`get(${f},"prototype")`);
      if (n.name) emit(`bindLocal(${env},${quote(n.name.text)},${f});`);
      for (const p of n.members)
        if (!ts.isConstructorDeclaration(p))
          property(
            ts.getModifiers(p as ts.MethodDeclaration)?.some((m) => m.kind === K.StaticKeyword)
              ? f
              : proto,
            p,
          );
      env = outer;
      return f;
    }
    if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return closure(n);
    if (member(n)) {
      const [o, k] = access(n);
      return temp(`get(${o},${k})`);
    }
    if (ts.isNewExpression(n))
      return temp(`construct(${expr(n.expression)},${argsOf(n.arguments ?? [])})`);
    if (ts.isCallExpression(n)) {
      let self = "V()",
        f: string;
      if (member(n.expression)) {
        const [o, k] = access(n.expression);
        self = o;
        f = temp(`get(${o},${k})`);
      } else f = expr(n.expression);
      const nested = n.arguments[1];
      if (
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.name.text === "defineProperties" &&
        n.arguments.length === 2 &&
        !ts.isSpreadElement(n.arguments[0]) &&
        ts.isCallExpression(nested) &&
        nested.arguments.length === 1 &&
        !ts.isSpreadElement(nested.arguments[0]) &&
        ts.isPropertyAccessExpression(nested.expression) &&
        nested.expression.name.text === "getOwnPropertyDescriptors"
      ) {
        const target = expr(n.arguments[0]),
          [receiver, k] = access(nested.expression),
          describe = temp(`get(${receiver},${k})`),
          source = expr(nested.arguments[0]);
        return temp(`copyOwnDescriptors(${self},${f},${target},${receiver},${describe},${source})`);
      }
      return temp(`call(${f},${self},${argsOf(n.arguments)})`);
    }
    if (ts.isTypeOfExpression(n))
      return temp(
        `typeOf(${ts.isIdentifier(n.expression) && !locals.name(n.expression) ? `lookup(${env},${quote(n.expression.text)})` : expr(n.expression)})`,
      );
    if (ts.isVoidExpression(n)) {
      expr(n.expression);
      return "V()";
    }
    if (ts.isDeleteExpression(n) && member(n.expression)) {
      const [o, k] = access(n.expression);
      return temp(`eraseKey(${o},${k})`);
    }
    if (ts.isConditionalExpression(n)) {
      const v = temp("V()");
      emit(`if(${expr(n.condition)}.truth()){`);
      emit(`${v}=${expr(n.whenTrue)};}else{`);
      emit(`${v}=${expr(n.whenFalse)};}`);
      return v;
    }
    if (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) {
      const op = n.operator;
      if (op === K.PlusPlusToken || op === K.MinusMinusToken) {
        const ref = reference(n.operand),
          x = temp(`${ref.read}.num()`),
          v = temp(ref.write(`${x}.num()${op === K.PlusPlusToken ? "+" : "-"}1`));
        return ts.isPostfixUnaryExpression(n) ? x : v;
      }
      const v = expr(n.operand);
      return temp(
        op === K.ExclamationToken
          ? `!${v}.truth()`
          : op === K.TildeToken
            ? `~bits(${v})`
            : op === K.MinusToken
              ? `-${v}.num()`
              : `${v}.num()`,
      );
    }
    if (ts.isBinaryExpression(n)) {
      const op = n.operatorToken.getText();
      if (op === "=" && ts.isArrayLiteralExpression(n.left)) {
        const x = expr(n.right);
        n.left.elements.forEach((el, i) => {
          if (!ts.isOmittedExpression(el)) emit(reference(el).write(`get(${x},${i})`) + ";");
        });
        return x;
      }
      if (n.operatorToken.kind >= K.FirstAssignment && n.operatorToken.kind <= K.LastAssignment) {
        const ref = reference(n.left),
          old = op === "=" ? "" : temp(ref.read),
          b = expr(n.right);
        return temp(ref.write(old ? binary(old, op.slice(0, -1), b, n) : b));
      }
      const a = expr(n.left);
      if (op === ",") return expr(n.right);
      if (["||", "&&", "??"].includes(op)) {
        const v = temp(a);
        emit(`if(${op === "||" ? "!" : ""}${v}.${op === "??" ? "nil" : "truth"}()){`);
        emit(`${v}=${expr(n.right)};}`);
        return v;
      }
      return temp(binary(a, op, expr(n.right), n));
    }
    return unsupported(n);
  }
  function statements(nodes: readonly ts.Statement[]) {
    batches(nodes.filter(ts.isFunctionDeclaration), (n) => {
      if (n.name) bind(n.name, closure(n));
    });
    // Only group statements whose bindings live in the enclosing environment.
    // Stack locals and control transfers must remain in their original scope.
    let pending: ts.Statement[] = [];
    for (const n of nodes) {
      if (ts.isFunctionDeclaration(n)) continue;
      if (
        ts.isExpressionStatement(n) ||
        (ts.isVariableStatement(n) &&
          n.declarationList.declarations.every(
            (d) => ts.isIdentifier(d.name) && !locals.name(d.name),
          ))
      ) {
        pending.push(n);
      } else {
        batches(pending, stmt);
        pending = [];
        stmt(n);
      }
    }
    batches(pending, stmt);
  }
  function declarations(list: ts.VariableDeclarationList) {
    for (const d of list.declarations) bind(d.name, d.initializer ? expr(d.initializer) : "V()");
  }
  function loopPart(n?: ts.Expression) {
    if (!n) return "";
    const prev = out;
    out = [];
    const v = expr(n);
    const result = `[&](){${out.join("\n")}return ${v}.truth();}()`;
    out = prev;
    return result;
  }
  function stmt(n: ts.Statement): void {
    if (ts.isBlock(n)) return scope(() => statements(n.statements));
    if (ts.isVariableStatement(n)) return declarations(n.declarationList);
    if (ts.isExpressionStatement(n)) {
      expr(n.expression);
      return;
    }
    if (ts.isReturnStatement(n))
      return emit(`return ${n.expression ? expr(n.expression) : "V()"};`);
    if (ts.isThrowStatement(n)) return emit(`throw ${expr(n.expression)};`);
    if (ts.isEmptyStatement(n)) return;
    if (ts.isIfStatement(n)) {
      emit(`if(${expr(n.expression)}.truth()){`);
      stmt(n.thenStatement);
      if (n.elseStatement) {
        emit("}else{");
        stmt(n.elseStatement);
      }
      return emit("}");
    }
    if (ts.isForOfStatement(n) || ts.isForInStatement(n)) {
      const x = id(),
        init = n.initializer;
      if (ts.isForOfStatement(n)) {
        const source = expr(n.expression),
          iterator = id();
        emit(
          `for(NativeIteration ${iterator}(${source});${iterator}.advance();){V ${x}=${iterator}.value;`,
        );
      } else emit(`for(V ${x}:keys(${expr(n.expression)})){`);
      scope(() => {
        if (ts.isVariableDeclarationList(init)) bind(init.declarations[0].name, x);
        else emit(reference(init).write(x) + ";");
        stmt(n.statement);
      });
      return emit("}");
    }
    if (ts.isForStatement(n))
      return scope(() => {
        if (n.initializer) {
          if (ts.isVariableDeclarationList(n.initializer)) declarations(n.initializer);
          else expr(n.initializer);
        }
        emit(`for(;${loopPart(n.condition)};${loopPart(n.incrementor)}){`);
        stmt(n.statement);
        emit("}");
      });
    if (ts.isDoStatement(n)) {
      emit("do{");
      stmt(n.statement);
      return emit(`}while(${loopPart(n.expression)});`);
    }
    if (ts.isWhileStatement(n)) {
      emit(`while(${loopPart(n.expression)}){`);
      stmt(n.statement);
      return emit("}");
    }
    if (ts.isBreakStatement(n) && !n.label) return emit("break;");
    if (ts.isContinueStatement(n) && !n.label) return emit("continue;");
    if (ts.isSwitchStatement(n)) {
      const x = expr(n.expression),
        index = temp("-1", "int");
      let fallback = -1;
      n.caseBlock.clauses.forEach((c, i) => {
        if (ts.isCaseClause(c)) {
          emit(`if(${index}<0){`);
          emit(`if(eq(${x},${expr(c.expression)}))${index}=${i};}`);
        } else fallback = i;
      });
      emit(`switch(${index}<0?${fallback}:${index}){`);
      n.caseBlock.clauses.forEach((c, i) => {
        emit(`case ${i}:{`);
        statements(c.statements);
        emit("}");
      });
      return emit("}");
    }
    if (ts.isTryStatement(n)) {
      emit("{");
      if (n.finallyBlock) {
        emit(`Finally ${id()}{[&](){`);
        stmt(n.finallyBlock);
        emit("}};");
      }
      if (n.catchClause) emit("try");
      stmt(n.tryBlock);
      if (n.catchClause) {
        const c = n.catchClause,
          x = id();
        emit(`catch(V ${x})`);
        scope(() => {
          if (c.variableDeclaration) bind(c.variableDeclaration.name, x);
          stmt(c.block);
        });
      }
      return emit("}");
    }
    unsupported(n);
  }
  statements(root.statements);
  return [
    '#include "native.hpp"',
    ...functions,
    'void gameplay(V global){bindLocal(global,"this",V());',
    ...out,
    "}",
    '#include "jni.hpp"',
  ].join("\n");
}
