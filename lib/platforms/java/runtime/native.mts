import { transformSync } from "esbuild";
import { createEmitter } from "./native-emitter.mts";
import { lowerSuspensions } from "./native-lowering.mts";
import { emitStatements } from "./native-statements.mts";

export function nativeCpp(js: string) {
  const code = transformSync(js, {
    target: "es2019",
    supported: { "async-await": false },
    legalComments: "none",
    charset: "utf8",
  }).code;
  const root = lowerSuspensions(code);
  const emitter = createEmitter(root);
  emitStatements(emitter, root.statements);
  return [
    '#include "native.hpp"',
    ...emitter.functions,
    'void gameplay(V global){bindLocal(global,"this",V());',
    ...emitter.out,
    "}",
    '#include "jni.hpp"',
  ].join("\n");
}
