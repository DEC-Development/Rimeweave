import { resolve } from "node:path";
import type { Plugin } from "esbuild";
import type { Config } from "../../project/types.mts";
import { entityRuntimePath } from "../../project/paths.mts";

const path = (value: string) => JSON.stringify(value.replaceAll("\\", "/"));

export function entityEntry(c: Config): { inject: string[]; plugins: Plugin[] } {
  if (!c.entities) return { inject: [], plugins: [] };
  return {
    inject: ["rimeweave:entity-bindings"],
    plugins: [
      {
        name: "rimeweave-entity-bindings",
        setup(build) {
          build.onResolve({ filter: /^rimeweave:entity-bindings$/ }, () => ({
            path: "entities",
            namespace: "rimeweave-registry",
          }));
          build.onLoad({ filter: /.*/, namespace: "rimeweave-registry" }, () => ({
            contents: `import definitions from ${path(resolve(c.root, c.entities!))};
import {bindEntityDefinitions} from ${path(entityRuntimePath)};
import {entities} from "@dec-development/rimeweave/runtime";
bindEntityDefinitions(${JSON.stringify(c.id)}, definitions, entities);`,
            resolveDir: c.root,
            loader: "js",
          }));
        },
      },
    ],
  };
}
