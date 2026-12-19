import { nativeAttributes } from "../../sdk/attributes.mts";
import type { Plugin } from "esbuild";

const statusDeclarations = {
  attributes: "defineAttribute",
  effects: "defineEffect",
  enchantments: "defineEnchantment",
} as const;

function declarationSource(path: string) {
  if (Object.hasOwn(statusDeclarations, path)) {
    const method = statusDeclarations[path as keyof typeof statusDeclarations];
    return `import {__status} from "@dec-development/rimeweave/runtime";
export function ${method}(definition){__status.${path}.register(definition);return definition;}
${path === "attributes" ? "export const nativeAttributes=" + JSON.stringify(nativeAttributes) + ";" : ""}`;
  }
  if (path === "combat")
    return 'import {combat} from "@dec-development/rimeweave/runtime";export function defineDamageType(definition){combat.register(definition);return definition;}';
  if (path === "block")
    return 'import {__content} from "@dec-development/rimeweave/runtime";export function defineBlock(definition){__content.block(definition);return definition;}';
  return `import {__content, world, effects} from "@dec-development/rimeweave/runtime";
export function defineItem(definition){
  if(!definition.food?.effects?.length){__content.item(definition);return definition;}
  const original=definition.events?.onConsume;
  __content.item({...definition,events:{...definition.events,onConsume(event){
    const entity=world.getEntity(event.player.id);
    if(entity)for(const grant of definition.food.effects){
      if(Math.random()<(grant.chance??1))effects.apply(entity,grant.effect,{durationTicks:grant.durationTicks,stacks:grant.stacks});
    }
    return original?.(event);
  }}});
  return definition;
}
export function defineProjectile(definition){__content.projectile(definition);return definition;}`;
}

/** The declaration API binds its callbacks when the real game loads the script. */
export function contentEntry(root: string): Plugin {
  return {
    name: "rimeweave-content-bindings",
    setup(builder) {
      builder.onResolve(
        {
          filter:
            /^@dec-development\/rimeweave\/(block|item|combat|attributes|effects|enchantments)$/,
        },
        (args) => ({
          path: args.path.split("/").at(-1)!,
          namespace: "rimeweave-content",
        }),
      );
      builder.onLoad({ filter: /.*/, namespace: "rimeweave-content" }, (args) => ({
        contents: declarationSource(args.path),
        resolveDir: root,
        loader: "js",
      }));
    },
  };
}
