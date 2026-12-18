import { build } from "esbuild";
import type { Config } from "../../project/types.mts";
import { entityEntry } from "../../compiler/entities/entry.mts";
import { entityRuntimePath } from "../../project/paths.mts";

const path = (value: string) => JSON.stringify(value.replaceAll("\\", "/"));

export function javaRuntimeFacade(global: string) {
  return `import {createEntityBindings} from ${path(entityRuntimePath)};
export const world = ${global}.world;
export const system = ${global}.system;
export const entities = createEntityBindings({world, system}, {watch(typeId) { world.__watchEntityEvents(typeId,true); return {
  drain() { return world.__entityEvents(typeId).map(record => {const [entityId,eventId]=record.split('\\t');return {entityId,eventId};}); },
  dispose() {world.__watchEntityEvents(typeId,false);}
}; }});
globalThis.__rimeweaveDispose = () => entities.dispose();`;
}

/** Bundle the SDK facade against the Java host supplied by ServerAdapter. */
export async function bundleJavaRuntime(c: Config): Promise<string> {
  const registry = entityEntry(c);
  const result = await build({
    entryPoints: [c.entry],
    bundle: true,
    write: false,
    format: "iife",
    platform: "neutral",
    target: "es2020",
    sourcemap: "inline",
    logLevel: "silent",
    inject: registry.inject,
    plugins: [
      ...registry.plugins,
      {
        name: "rimeweave-java-runtime",
        setup(builder) {
          builder.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "rimeweave-java",
          }));
          builder.onLoad({ filter: /.*/, namespace: "rimeweave-java" }, () => ({
            contents: javaRuntimeFacade("globalThis.__rimeweaveNative"),
            loader: "js",
            resolveDir: c.root,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}
