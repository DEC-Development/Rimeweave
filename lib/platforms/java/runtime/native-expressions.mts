import ts from "typescript";
import { quote, type NativeEmitter } from "./native-emitter.mts";
import { createOperators } from "./native-operators.mts";

const K = ts.SyntaxKind;
const member = (n: ts.Node): n is ts.PropertyAccessExpression | ts.ElementAccessExpression =>
  ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n);

export function createExpressions(
  emitter: NativeEmitter,
  closure: (n: ts.FunctionLikeDeclaration) => string,
) {
  const { locals, emit, temp, unsupported, batches } = emitter;
  const { binary, arithmetic } = createOperators(emitter);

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
      const v = local ?? `slot(${emitter.env},${quote(n.text)})`;
      return { read: v, write: (s: string) => `(${v}=${s})` };
    }
    if (member(n)) {
      const [o, k] = access(n);
      return { read: `get(${o},${k})`, write: (s: string) => `set(${o},${k},${s})` };
    }
    return unsupported(n);
  }

  function expr(n: ts.Expression): string {
    if (ts.isParenthesizedExpression(n)) return expr(n.expression);
    if (ts.isBinaryExpression(n)) {
      const raw = arithmetic(n);
      if (raw !== undefined) return temp(`V(${raw})`);
    }
    if (ts.isIdentifier(n)) return temp(locals.name(n) ?? `slot(${emitter.env},${quote(n.text)})`);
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
    if (n.kind === K.ThisKeyword) return temp(`slot(${emitter.env},"this")`);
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
      const outer = emitter.env;
      if (n.name) emitter.env = temp(`frame(${outer})`);
      const ctor = n.members.find(ts.isConstructorDeclaration),
        f = ctor ? closure(ctor) : temp("fn(emptyCtor)"),
        proto = temp(`get(${f},"prototype")`);
      if (n.name) emit(`bindLocal(${emitter.env},${quote(n.name.text)},${f});`);
      for (const p of n.members)
        if (!ts.isConstructorDeclaration(p))
          property(
            ts.getModifiers(p as ts.MethodDeclaration)?.some((m) => m.kind === K.StaticKeyword)
              ? f
              : proto,
            p,
          );
      emitter.env = outer;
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
        `typeOf(${ts.isIdentifier(n.expression) && !locals.name(n.expression) ? `lookup(${emitter.env},${quote(n.expression.text)})` : expr(n.expression)})`,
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

  return { expr, key, reference };
}
