import type { Plugin } from "esbuild";

/** The declaration API binds its callbacks when the real game loads the script. */
export function contentEntry(root: string): Plugin {
  return {
    name: "rimeweave-content-bindings",
    setup(builder) {
      builder.onResolve({ filter: /^@dec-development\/rimeweave\/(block|item|combat)$/ }, (args) => ({
        path: args.path.split("/").at(-1)!,
        namespace: "rimeweave-content",
      }));
      builder.onLoad({ filter: /.*/, namespace: "rimeweave-content" }, (args) => ({
        contents: args.path==="combat"?'import {combat} from "@dec-development/rimeweave/runtime";export function defineDamageType(definition){combat.register(definition);return definition;}':`import {__content} from "@dec-development/rimeweave/runtime";\nexport function ${args.path === "block" ? "defineBlock" : "defineItem"}(definition){__content.${args.path}(definition);return definition;}
${args.path === "item" ? "export function defineProjectile(definition){__content.projectile(definition);return definition;}" : ""}`,
        resolveDir: root,
        loader: "js",
      }));
    },
  };
}
