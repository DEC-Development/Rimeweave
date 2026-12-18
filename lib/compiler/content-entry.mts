import type { Plugin } from "esbuild";

/** The declaration API binds its callbacks when the real game loads the script. */
export function contentEntry(root: string): Plugin {
  return {
    name: "rimeweave-content-bindings",
    setup(builder) {
      builder.onResolve({ filter: /^@dec-development\/rimeweave\/(block|item)$/ }, (args) => ({
        path: args.path.endsWith("/block") ? "block" : "item",
        namespace: "rimeweave-content",
      }));
      builder.onLoad({ filter: /.*/, namespace: "rimeweave-content" }, (args) => ({
        contents: `import {__content} from "@dec-development/rimeweave/runtime";\nexport function ${args.path === "block" ? "defineBlock" : "defineItem"}(definition){__content.${args.path}(definition);return definition;}`,
        resolveDir: root,
        loader: "js",
      }));
    },
  };
}
