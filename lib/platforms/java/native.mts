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

export function nativeCpp(js: string) {
  // Normalize optional chains and logical assignment while preserving getters in object literals.
  const code = transformSync(js, { target: "es2019", legalComments: "none", charset: "utf8" }).code;
  const root = ts.createSourceFile(
    "bundle.js",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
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
  function scope(body: () => void) {
    const outer = env;
    emit("{");
    env = temp(`frame(${outer})`);
    body();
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
      emit(`bindLocal(${env},${quote(n.text)},${x});`);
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
    emit(`static V ${name}(V parent,V self,const Args& args){V local=frame(parent);`);
    if (!ts.isArrowFunction(n)) emit('bindLocal(local,"this",self);');
    if (ts.isFunctionExpression(n) && n.name)
      emit(`bindLocal(local,${quote(n.name.text)},fn(${name},parent));`);
    n.parameters.forEach((p, i) =>
      bind(p.name, p.dotDotDotToken ? `tailArgs(args,${i})` : `arg(args,${i})`, p.initializer),
    );
    if (ts.isBlock(n.body)) statements(n.body.statements);
    else emit(`return ${expr(n.body)};`);
    emit("return V();}");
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
  function argsOf(list: readonly ts.Expression[]) {
    const a = temp("{}", "Args");
    for (const n of list) {
      if (ts.isSpreadElement(n)) emit(`spread(${a},${expr(n.expression)});`);
      else emit(`${a}.push_back(${expr(n)});`);
    }
    return a;
  }
  function reference(n: ts.Expression) {
    if (ts.isIdentifier(n)) {
      const v = `slot(${env},${quote(n.text)})`;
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
  function expr(n: ts.Expression): string {
    if (ts.isParenthesizedExpression(n)) return expr(n.expression);
    if (ts.isIdentifier(n)) return temp(`slot(${env},${quote(n.text)})`);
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
      const o = temp("obj()");
      for (const p of n.properties) property(o, p);
      return o;
    }
    if (ts.isClassExpression(n)) {
      if (n.heritageClauses) return unsupported(n);
      const ctor = n.members.find(ts.isConstructorDeclaration),
        f = ctor ? closure(ctor) : temp("fn(emptyCtor)"),
        proto = temp(`get(${f},"prototype")`);
      for (const p of n.members)
        if (!ts.isConstructorDeclaration(p))
          property(
            ts.getModifiers(p as ts.MethodDeclaration)?.some((m) => m.kind === K.StaticKeyword)
              ? f
              : proto,
            p,
          );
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
        emit(
          `if(!${f}.isFunction())throw V("Missing method at line ${root.getLineAndCharacterOfPosition(n.getStart()).line + 1}: "+${k}.str());`,
        );
      } else f = expr(n.expression);
      return temp(`call(${f},${self},${argsOf(n.arguments)})`);
    }
    if (ts.isTypeOfExpression(n))
      return temp(
        `typeOf(${ts.isIdentifier(n.expression) ? `lookup(${env},${quote(n.expression.text)})` : expr(n.expression)})`,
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
    for (const n of nodes) if (ts.isFunctionDeclaration(n) && n.name) bind(n.name, closure(n));
    for (const n of nodes) if (!ts.isFunctionDeclaration(n)) stmt(n);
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
      emit(`for(V ${x}:${ts.isForOfStatement(n) ? "items" : "keys"}(${expr(n.expression)})){`);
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
    "void gameplay(V global){",
    ...out,
    "}",
    '#include "jni.hpp"',
  ].join("\n");
}
