import ts from "typescript";
import { quote, type NativeEmitter } from "./native-emitter.mts";
import { createExpressions } from "./native-expressions.mts";

const K = ts.SyntaxKind;

export function emitStatements(emitter: NativeEmitter, nodes: readonly ts.Statement[]) {
  const { locals, functions, id, emit, temp, unsupported, batches } = emitter;
  const { expr, key, reference } = createExpressions(emitter, closure);

  let needsFrame = false;
  function scope(body: () => void) {
    const previous = needsFrame;
    needsFrame = false;
    const outer = emitter.env;
    emit("{");
    const start = emitter.out.length;
    emitter.env = temp(`frame(${outer})`);
    body();
    if (!needsFrame) emitter.out[start] = `const V& ${emitter.env}=${outer};`;
    needsFrame = previous;
    emitter.env = outer;
    emit("}");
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
        emit(`bindLocal(${emitter.env},${quote(n.text)},${x});`);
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
    const prev = emitter.out,
      outer = emitter.env,
      name = id();
    emitter.out = [];
    emitter.env = "local";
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
    emitter.out[0] = `static V ${name}(V parent,V self,const Args& args){V local=${needsFrame ? "frame(parent)" : "parent"};`;
    needsFrame = previous;
    functions.push(emitter.out.join("\n"));
    emitter.out = prev;
    emitter.env = outer;
    return temp(`fn(${name},${emitter.env})`);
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
    const prev = emitter.out;
    emitter.out = [];
    const v = expr(n);
    const result = `[&](){${emitter.out.join("\n")}return ${v}.truth();}()`;
    emitter.out = prev;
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

  statements(nodes);
}
