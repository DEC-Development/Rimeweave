import type { SpawnDefinition } from "../../../sdk/spawning.mts";
import { objectDefinition } from "../../../sdk/object.mts";
import { compileStateViews } from "../blocks/state-views.mts";
import * as gen from "../../../sdk/worldgen.mts";
import type { AttributeDefinition } from "../../../sdk/attributes.mts";
import type { EffectDefinition } from "../../../sdk/effects.mts";
import type { EnchantmentDefinition } from "../../../sdk/enchantments.mts";
import ts from "typescript";
import { compileHudPointer, compileHudRender } from "../ui/render.mts";
import type { HudDefinition } from "../../../sdk/ui/index.mts";
import * as ui from "../../../sdk/ui/index.mts";
import { definePlayerAnimation, type PlayerAnimation } from "../../../sdk/motion.mts";
import { playerAnimationEntity } from "../entities/player-animation.mts";
import { normalizeVisualPredicates } from "../entities/visual-condition.mts";
import { lowerEntityActions } from "../../../sdk/entity-actions.mts";
import type { DamageTypeDefinition } from "../../../sdk/combat.mts";
import { defineRecipe } from "../../../sdk/recipe.mts";
import { defineLootTable } from "../../../sdk/loot.mts";
import type { ParticleEffect, ParticleId, ParticleVariables } from "../../../sdk/particles.mts";
import type { Config } from "../../project/types.mts";
import type { ModuleSymbols, DeclarationKind } from "./symbols.mts";
import type { Registry } from "./registry.mts";
import type { Evaluator } from "./evaluate.mts";
import { entityPredicates } from "./predicates.mts";
import { registerContent } from "./objects.mts";
export function register(
  declaration: DeclarationKind,
  node: ts.CallExpression,
  args: unknown[],
  c: Config,
  symbols: ModuleSymbols,
  registry: Registry,
  evaluator: Evaluator,
) {
  const { source, variables, uiImports, uiNamespaces } = symbols;
  const {
    fogs,
    spawning,
    ores,
    features,
    structures,
    landmarks,
    dimensions,
    playerAnimations,
    entities,
    particles,
    huds,
    references,
    lootTables,
    recipes,
    damageTypes,
    attributes,
    effects,
    enchantments,
  } = registry;
  const { callbacks, evaluateState, evaluate, unsupported } = evaluator;
  const compileRender = (render: Function) =>
    compileHudRender(render, source, variables, uiImports, uiNamespaces);

  if (declaration === "item" || declaration === "block" || declaration === "entity") {
    if (args.length !== 2) return unsupported(node);
    const definition = objectDefinition(declaration, args[0] as string, args[1] as object);
    if (declaration === "block") compileStateViews(definition, callbacks, evaluateState);
    args.splice(0, 2, definition);
    declaration =
      declaration === "item"
        ? "defineItem"
        : declaration === "block"
          ? "defineBlock"
          : "defineEntity";
  }
  if (
    declaration === "itemRef" ||
    declaration === "blockRef" ||
    declaration === "entityRef" ||
    declaration === "projectileRef"
  ) {
    const [id] = args;
    if (declaration === "itemRef" && args.length === 2) {
      const owner = args[1];
      if (
        typeof id !== "string" ||
        !/^[a-z0-9_]+$/.test(id) ||
        typeof owner !== "string" ||
        !Object.hasOwn(c.dependencies ?? {}, owner)
      )
        throw Error("Invalid dependency item: " + owner + ":" + id);
      return owner + ":" + id;
    }
    if (typeof id !== "string" || args.length !== 1) return unsupported(node);
    references.push({ kind: declaration, id });
    return { id };
  }
  if (declaration === "defineFog") {
    const fog = args[0] as gen.Fog;
    if (args.length !== 1 || !fog?.air || !/^[a-z0-9_]+$/.test(fog.id)) return unsupported(node);
    if (fogs.some((other) => other.id === fog.id)) throw Error("Duplicate fog: " + fog.id);
    fogs.push(fog);
    return fog;
  }
  if (declaration === "defineSpawn") {
    const definition = args[0] as SpawnDefinition;
    if (args.length !== 1 || !definition?.rules?.length) return unsupported(node);
    spawning.push(definition);
    return definition;
  }
  if (
    declaration === "defineOre" ||
    declaration === "defineFeature" ||
    declaration === "defineStructures"
  ) {
    const [value] = args;
    if (args.length !== 1 || !value || typeof value !== "object" || Array.isArray(value))
      return unsupported(node);
    if (declaration === "defineOre") ores.push(value as gen.OreFeature);
    else if (declaration === "defineFeature") features.push(value as gen.BlockFeature);
    else structures.push(value as Partial<gen.StructureDefinitions>);
    return value;
  }
  if (declaration === "defineLandmarks") {
    const set = gen.defineLandmarks(...(args as Parameters<typeof gen.defineLandmarks>));
    landmarks.push(set);
    return set;
  }
  if (declaration === "defineDimension") {
    const world = gen.defineDimension(...(args as Parameters<typeof gen.defineDimension>));
    dimensions.add(world);
    return world;
  }
  if (declaration === "defineParticle") {
    if (args.length !== 3) return unsupported(node);
    const effect = { id: args[0], variables: args[1], definition: args[2] } as ParticleEffect<
      ParticleId,
      ParticleVariables
    >;
    particles.add(effect);
    return effect;
  }
  if (declaration === "defineScreen") {
    const options = args[0] as ui.ScreenOptions;
    const render = options.render && compileRender(options.render);
    const screen = ui.defineScreen(
      render ? { id: options.id, title: options.title, render: () => render({}) } : options,
    );
    huds.add(screen as unknown as HudDefinition);
    return screen;
  }
  if (declaration === "defineHud") {
    const hud = args[0] as HudDefinition;
    const compiled = hud.render ? { ...hud, render: compileRender(hud.render) } : hud;
    const interactive = hud.onPointer
      ? {
          ...compiled,
          onPointer: compileHudPointer(hud.onPointer, source, variables, uiImports, uiNamespaces),
        }
      : compiled;
    huds.add(interactive);
    return interactive;
  }

  if (
    declaration === "defineBlock" ||
    declaration === "defineItem" ||
    declaration === "defineProjectile"
  )
    return registerContent(declaration, args, c, registry, evaluator);
  const { normalizeAI, staticAIConstant } = entityPredicates(symbols, evaluate);
  if (declaration === "definePlayerAnimation") {
    const animation = definePlayerAnimation(args[0] as string, args[1] as PlayerAnimation["clip"]);
    normalizeVisualPredicates(playerAnimationEntity([animation]), staticAIConstant);
    playerAnimations.add(animation);
    return animation;
  }
  if (declaration === "defineAttribute") {
    attributes.add(args[0] as AttributeDefinition);
    return args[0];
  }
  if (declaration === "defineEffect") {
    effects.add(args[0] as EffectDefinition);
    return args[0];
  }
  if (declaration === "defineEnchantment") {
    enchantments.add(args[0] as EnchantmentDefinition);
    return args[0];
  }
  if (declaration === "defineDamageType") {
    damageTypes.add(args[0] as DamageTypeDefinition);
    return args[0];
  }
  if (declaration === "defineRecipe") {
    const recipe = defineRecipe(args[0] as Parameters<typeof defineRecipe>[0]);
    recipes.add(recipe);
    return recipe;
  }
  if (declaration === "defineLootTable") {
    const table = defineLootTable(args[0] as Parameters<typeof defineLootTable>[0]);
    lootTables.add(table);
    return table;
  }
  const definitions = args.map((arg) =>
    normalizeAI(lowerEntityActions(arg as Parameters<typeof lowerEntityActions>[0], c.id)),
  );
  for (const definition of definitions) entities.add(definition);
  return declaration === "defineEntity" ? definitions[0] : definitions;
}
