import type { BlockPlan } from "../../sdk/content-plan.mts";
import { fileURLToPath } from "node:url";
import { nativeAttributes } from "../../sdk/attributes.mts";
import type { Plugin } from "esbuild";

const statusDeclarations = {
  attributes: "defineAttribute",
  effects: "defineEffect",
  enchantments: "defineEnchantment",
} as const;

function declarationSource(path: string, views: string) {
  if (Object.hasOwn(statusDeclarations, path)) {
    const method = statusDeclarations[path as keyof typeof statusDeclarations];
    return `import {__status} from "@dec-development/rimeweave/runtime";
export function ${method}(definition){__status.${path}.register(definition);return definition;}
${path === "attributes" ? "export const nativeAttributes=" + JSON.stringify(nativeAttributes) + ";" : ""}`;
  }
  if (path === "combat")
    return 'import {combat} from "@dec-development/rimeweave/runtime";export function defineDamageType(definition){combat.register(definition);return definition;}';
  const shared = JSON.stringify(fileURLToPath(new URL("../../sdk/object.mts", import.meta.url)));
  if (path === "block")
    return `import {__content,__scripts} from "@dec-development/rimeweave/runtime";
import {objectDefinition} from ${shared};
export function block(id, options){return defineBlock(objectDefinition("block",id,options));}
const views=${views};
export function defineBlock(definition){__content.block(__scripts.block(definition,views[definition.id]));return definition;}`;
  return `import {__content, __scripts, world, effects} from "@dec-development/rimeweave/runtime";
import {objectDefinition} from ${shared};
export function item(id, options){return defineItem(objectDefinition("item",id,options));}
export function defineItem(input){
  const definition=__scripts.item(input);
  if(!definition.food?.effects?.length){__content.item(definition);return input;}
  const original=definition.events?.onConsume;
  __content.item({...definition,events:{...definition.events,onConsume(event){
    const entity=world.getEntity(event.player.id);
    if(entity)for(const grant of definition.food.effects){
      if(Math.random()<(grant.chance??1))effects.apply(entity,grant.effect,{durationTicks:grant.durationTicks,stacks:grant.stacks});
    }
    return original?.(event);
  }}});
  return input;
}
export function defineProjectile(definition){__content.projectile(__scripts.projectile(definition));return definition;}`;
}

/** The declaration API binds its callbacks when the real game loads the script. */
export function contentEntry(root: string, blocks: BlockPlan[]): Plugin {
  const views = JSON.stringify(
    Object.fromEntries(
      blocks
        .filter((b) => b.states?.rw_view)
        .map((block) => [
          block.id,
          block.states!.rw_view.map((name) => {
            const { when, ...view } = block.variants?.find((v) => v.when.rw_view === name) ?? {
              when: {},
            };
            return view;
          }),
        ]),
    ),
  );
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
        contents: declarationSource(args.path, views),
        resolveDir: root,
        loader: "js",
      }));
    },
  };
}
