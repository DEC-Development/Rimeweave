import ts from "typescript";
import { localBindings } from "./native-bindings.mts";

// All identifiers, literals and operators are emitted through typed AST nodes.
// Never interpolate source text as C++ tokens.
export const quote = (text: string) =>
  '"' +
  Array.from(Buffer.from(text), (b) =>
    b >= 32 && b < 127 && b !== 34 && b !== 92
      ? String.fromCharCode(b)
      : "\\" + b.toString(8).padStart(3, "0"),
  ).join("") +
  '"';

export function createEmitter(root: ts.SourceFile) {
  let serial = 0;
  const id = () => `t${serial++}`;
  const emit = (s: string): void => {
    emitter.out.push(s);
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

  // A bundled data table can emit tens of thousands of temporaries into one
  // initializer. Keep each batch in a separate native stack frame, capturing
  // its destination and lexical bindings by reference in evaluation order.
  function batches<T>(nodes: readonly T[], emitItem: (item: T) => void) {
    let start = emitter.out.length;
    for (const item of nodes) {
      emitItem(item);
      if (emitter.out.length - start >= 256) {
        emitter.out.splice(start, 0, "[&]() __attribute__((noinline)) {");
        emit("}();");
        start = emitter.out.length;
      }
    }
  }

  const emitter = {
    locals: localBindings(root),
    env: "global",
    out: [] as string[],
    functions: [] as string[],
    id,
    emit,
    temp,
    unsupported,
    batches,
  };
  return emitter;
}

export type NativeEmitter = ReturnType<typeof createEmitter>;
