import type { SpawnDefinition } from "../../sdk/spawning.mts";
import { collectWorldgen } from "./vanilla-worldgen.mts";
import * as vanilla from "../../sdk/vanilla.mts";
import { objectDefinition } from "../../sdk/object.mts";
import { compileStateViews, stateFunction } from "./blocks/state-views.mts";
import * as gen from "../../sdk/worldgen.mts";
import { surface } from "../../sdk/surface.mts";
import { creative } from "../../sdk/creative.mts";
import type { BlockPlan, ItemPlan, ProjectilePlan } from "../../sdk/content-plan.mts";
import { nativeAttributes } from "../../sdk/attributes.mts";
import type { AttributeDefinition } from "../../sdk/attributes.mts";
import type { EffectDefinition } from "../../sdk/effects.mts";
import type { EnchantmentDefinition } from "../../sdk/enchantments.mts";
import { build } from "esbuild";
import { dirname } from "node:path";
import ts from "typescript";
import { components, compileHudPointer, compileHudRender } from "./ui/render.mts";
import { stripPreviewFunctions } from "../project/preview-syntax.mts";
import type { HudDefinition } from "../../sdk/ui/index.mts";
import * as ui from "../../sdk/ui/index.mts";
import { motion, definePlayerAnimation, type PlayerAnimation } from "../../sdk/motion.mts";
import { ai } from "../../sdk/entity-ai.mts";
import { compileEntityPredicate } from "./entities/predicate.mts";
import { playerAnimationEntity } from "./entities/player-animation.mts";
import { normalizeVisualPredicates } from "./entities/visual-condition.mts";
import type { EntityPlan } from "../../sdk/entity-plan.mts";
import { lowerEntityActions } from "../../sdk/entity-actions.mts";

import { blockViews, applyViews } from "./blocks/render.mts";
import { scriptHooks } from "../../sdk/script.mts";
import type { DamageTypeDefinition } from "../../sdk/combat.mts";
import { defineRecipe, type RecipeDefinition } from "../../sdk/recipe.mts";
import { defineLootTable, type LootTableDefinition } from "../../sdk/loot.mts";

import type { ParticleEffect, ParticleId, ParticleVariables } from "../../sdk/particles.mts";
import type { Config } from "../project/types.mts";
import { lowerUiBranches } from "./ui/branches.mts";
import { lowerPlayerHuds } from "./ui/player-hud.mts";
import { projectSources } from "./source.mts";

export interface Declarations {
  dimensions?: gen.WorldDefinition[];
  landmarks?: ReturnType<typeof gen.defineLandmarks>[];
  worldgen?: gen.WorldgenDefinition;
  fogs?: readonly gen.Fog[];
  spawning?: readonly SpawnDefinition[];
  creativeSequence?: string[];
  rendering?: boolean;
  choices?: boolean;
  worldViews?: boolean;
  playerScale?: boolean;
  huds: HudDefinition[];
  playerAnimations?: PlayerAnimation[];
  entities: EntityPlan[];
  particles: ParticleEffect<ParticleId, ParticleVariables>[];
  blocks: BlockPlan[];
  items: ItemPlan[];
  projectiles: ProjectilePlan[];
  recipes: RecipeDefinition[];
  lootTables: LootTableDefinition[];
  damageTypes: DamageTypeDefinition[];
  attributes: AttributeDefinition[];
  effects: EffectDefinition[];
  enchantments: EnchantmentDefinition[];
}

/** Legacy explicit entry files may also be imported by the application. */
export function mergeLegacyDeclarations<T extends { id: string }>(
  discovered: T[],
  legacy: T[],
): T[] {
  const result = [...discovered];
  const seen = new Set<string>();
  const shape = (value: unknown) =>
    JSON.stringify(value, (_key, item) => (typeof item === "function" ? "<callback>" : item));
  for (const definition of legacy) {
    if (seen.has(definition.id)) throw Error("Duplicate resource identifier: " + definition.id);
    seen.add(definition.id);
    const existing = discovered.find((item) => item?.id === definition?.id);
    if (!existing) result.push(definition);
    else if (shape(existing) !== shape(definition))
      throw Error("Conflicting resource definitions: " + definition.id);
  }
  return result;
}

const spawnModule = "@dec-development/rimeweave/spawning";
const worldModule="@dec-development/rimeweave/worldgen";
const factories={landmarkRef:gen.landmarkRef,compound:gen.compound,stamp:gen.stamp,grove:gen.grove,scatter:gen.scatter,ore:gen.ore,terrain:gen.terrain,biome:gen.biome,landmark:gen.landmark,template:gen.template,box:gen.box,portal:gen.portal};
type ReferenceKind = "itemRef" | "blockRef" | "entityRef" | "projectileRef";
type DeclarationKind = "block" | "item" | "entity" | ReferenceKind | "defineFog" | "defineSpawn" | "defineOre" | "defineFeature" | "defineStructures" | "defineLandmarks" | "defineDimension" | "definePlayerAnimation" | "defineEntity" | "defineEntities" | "defineParticle" | "defineBlock" | "defineItem" | "defineHud" | "defineScreen" | "defineProjectile" | "defineRecipe" | "defineLootTable" | "defineDamageType" | "defineAttribute" | "defineEffect" | "defineEnchantment";
const statusModules={"@dec-development/rimeweave/attributes":"defineAttribute","@dec-development/rimeweave/effects":"defineEffect","@dec-development/rimeweave/enchantments":"defineEnchantment"} as const;
const combatModule="@dec-development/rimeweave/combat";
const recipeModule="@dec-development/rimeweave/recipe";
const resourceModule = "@dec-development/rimeweave/resource";
const vanillaModule = "@dec-development/rimeweave/vanilla";
const lootModule="@dec-development/rimeweave/loot";
const uiModule = "@dec-development/rimeweave/ui";
const uiFactories = { ...components, Slot: ui.Slot, SlotGrid: ui.SlotGrid, defineContainerScreen: ui.defineContainerScreen };
const entityModule = "@dec-development/rimeweave/entity";
const particleModule = "@dec-development/rimeweave/particles";
const blockModule = "@dec-development/rimeweave/block", itemModule = "@dec-development/rimeweave/item";

/** Collect resource declarations from the application module graph without executing gameplay code. */
export async function discoverDeclarations(c: Config, previewSource?: string, inputs?: Set<string>): Promise<Declarations> {
  const result = await build({
    ...(previewSource === undefined ? { entryPoints: [c.entry] } : {
      stdin: { contents: lowerPlayerHuds(c.entry, lowerUiBranches(c.entry, stripPreviewFunctions(ts, c.entry, previewSource))), sourcefile: c.entry, resolveDir: dirname(c.entry), loader: "ts" },
    }),
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    treeShaking: false,
    logLevel: "silent",
    external: ["@dec-development/rimeweave", "@dec-development/rimeweave/*", "@minecraft/*"],
    plugins:[projectSources(c,"compile", inputs)],
  });
  const source = ts.createSourceFile(
    "project-declarations.js",
    result.outputFiles[0].text,
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.JS,
  );
  let rendering = false, choices = false, worldViews = false, playerScale = false;
  const fogs: gen.Fog[] = [];
  const spawning: SpawnDefinition[] = [];
  const ores: gen.OreFeature[] = [];
  const features: gen.BlockFeature[] = [];
  const structures: Partial<gen.StructureDefinitions>[] = [];
  const landmarks: ReturnType<typeof gen.defineLandmarks>[] = [];
  const dimensions=new Set<gen.WorldDefinition>(), worldImports=new Map<string,string>();
  const creativeImports = new Set<string>();
  const arrangements: ReturnType<typeof creative.arrange>[] = [];
  const creativeModule = "@dec-development/rimeweave/creative";
  const surfaceImports=new Set<string>(), motionImports=new Set<string>(), aiImports=new Set<string>(), attributeImports=new Set<string>();
  const uiImports=new Map<string,string>(),uiNamespaces=new Set<string>();
  const direct = new Map<string, DeclarationKind>(),
    namespaces = new Map<string, string>();
  const variables = new Map<string, ts.Expression | ts.FunctionDeclaration>();
  const compileRender = (render: Function) =>
    compileHudRender(render, source, variables, uiImports, uiNamespaces);
  const cache = new Map<ts.Node, unknown>(),
    evaluating = new Set<ts.Node>();
  const playerAnimations=new Set<PlayerAnimation>();
  const entities = new Set<EntityPlan>(),
    particles = new Set<ParticleEffect<ParticleId, ParticleVariables>>();
  const huds=new Set<HudDefinition>();
  const references: { kind: ReferenceKind; id: string }[] = [];
  const vanillaImports = new Map<string, keyof typeof vanilla>();
  const lootTables=new Set<LootTableDefinition>();
  const blocks = new Set<BlockPlan>(), items = new Set<ItemPlan>(), projectiles = new Set<ProjectilePlan>(), recipes=new Set<RecipeDefinition>(), damageTypes=new Set<DamageTypeDefinition>(), attributes=new Set<AttributeDefinition>(), effects=new Set<EffectDefinition>(), enchantments=new Set<EnchantmentDefinition>();

  function kind(module: string, name: string): DeclarationKind | undefined {
    if ((module === blockModule && name === "block") || (module === itemModule && name === "item") ||
        (module === entityModule && name === "entity")) return name;
    if (module === entityModule && (name === "defineEntity" || name === "defineEntities" || name === "definePlayerAnimation"))
      return name;
    if (module === spawnModule && name === "defineSpawn") return name;
    if (module === worldModule && (name === "defineFog" || name === "defineLandmarks" || name === "defineDimension" || name === "defineOre" || name === "defineFeature" || name === "defineStructures")) return name;
    if (module === particleModule && name === "defineParticle") return name;
    if (module === blockModule && name === "defineBlock") return name;
    if (module === resourceModule && (name === "itemRef" || name === "blockRef" || name === "entityRef" || name === "projectileRef")) return name;
    if (module === itemModule && (name === "defineItem" || name === "defineProjectile")) return name;
    if(Object.hasOwn(statusModules,module)&&statusModules[module as keyof typeof statusModules]===name)return name;
    if(module===combatModule&&name==="defineDamageType")return name;
    if(module===recipeModule&&name==="defineRecipe")return name;
    if(module===lootModule&&name==="defineLootTable")return name;
    if (module === uiModule && name === "definePlayerHud") return "defineHud";
    if (module === uiModule && (name === "defineHud" || name === "defineScreen")) return name;
  }
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const module = statement.moduleSpecifier.text,
        bindings = statement.importClause?.namedBindings;
      if (module === "@dec-development/rimeweave/render") rendering = true;
      if (module === creativeModule && bindings) {
        if (ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, module);
        else for (const binding of bindings.elements)
          if ((binding.propertyName ?? binding.name).text === "creative") creativeImports.add(binding.name.text);
        continue;
      }
      if(module===worldModule&&bindings&&ts.isNamedImports(bindings))for(const b of bindings.elements)worldImports.set(b.name.text,(b.propertyName??b.name).text);
      if (![spawnModule,worldModule,entityModule,particleModule,blockModule,itemModule,uiModule,recipeModule,lootModule,resourceModule,vanillaModule,combatModule,...Object.keys(statusModules)].includes(module)) continue;
      if(module===uiModule&&bindings){
        if(ts.isNamespaceImport(bindings))uiNamespaces.add(bindings.name.text);
        else if(ts.isNamedImports(bindings))for(const binding of bindings.elements)uiImports.set(binding.name.text,(binding.propertyName??binding.name).text);
      }

      if (bindings && ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, module);
      if (bindings && ts.isNamedImports(bindings))
        for (const binding of bindings.elements) {
          if(module===entityModule&&(binding.propertyName??binding.name).text==="surface")surfaceImports.add(binding.name.text);
          if(module===entityModule&&(binding.propertyName??binding.name).text==="motion")motionImports.add(binding.name.text);
          if(module===entityModule&&(binding.propertyName??binding.name).text==="ai")aiImports.add(binding.name.text);
          if (module === vanillaModule) {
            const name = (binding.propertyName ?? binding.name).text;
            if (Object.hasOwn(vanilla, name)) vanillaImports.set(binding.name.text, name as keyof typeof vanilla);
          }
          if(module==="@dec-development/rimeweave/attributes"&&(binding.propertyName??binding.name).text==="nativeAttributes")attributeImports.add(binding.name.text);
          const declaration = kind(module, (binding.propertyName ?? binding.name).text);
          if (declaration) direct.set(binding.name.text, declaration);
        }
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.initializer)
          variables.set(declaration.name.text, declaration.initializer);
      }
    } else if (ts.isFunctionDeclaration(statement) && statement.name && statement.body)
      variables.set(statement.name.text, statement);
  }

  function creativeMethod(callee: ts.Expression) {
    if (!ts.isPropertyAccessExpression(callee) || !Object.hasOwn(creative, callee.name.text)) return;
    const owner = callee.expression;
    if ((ts.isIdentifier(owner) && creativeImports.has(owner.text)) ||
        (ts.isPropertyAccessExpression(owner) && owner.name.text === "creative" &&
         ts.isIdentifier(owner.expression) && namespaces.get(owner.expression.text) === creativeModule))
      return callee.name.text as keyof typeof creative;
  }
  function registration(
    expression: ts.Expression,
    seen = new Set<ts.Node>(),
  ): DeclarationKind | undefined {
    if (seen.has(expression)) return;
    seen.add(expression);
    if (ts.isParenthesizedExpression(expression)) return registration(expression.expression, seen);
    if (ts.isIdentifier(expression)) {
      const imported = direct.get(expression.text);
      if (imported) return imported;
      const initializer = variables.get(expression.text);
      if (initializer && !ts.isFunctionDeclaration(initializer))
        return registration(initializer, seen);
    }
    if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)) {
      const module = namespaces.get(expression.expression.text);
      if (module) return kind(module, expression.name.text);
    }
  }

  function isAI(expression:ts.Expression,seen=new Set<ts.Node>()):boolean {
    if(seen.has(expression))return false;
    seen.add(expression);
    if(ts.isIdentifier(expression)){
      if(aiImports.has(expression.text))return true;
      const local=variables.get(expression.text);
      return !!local&&!ts.isFunctionDeclaration(local)&&isAI(local,seen);
    }
    return ts.isPropertyAccessExpression(expression)&&expression.name.text==="ai"&&ts.isIdentifier(expression.expression)&&namespaces.get(expression.expression.text)===entityModule;
  }
  const writes=new Set<string>();
  function collectWrites(node:ts.Node) {
    if (ts.isPropertyAccessExpression(node)) {
      if (node.name.text === "openChoices") choices = true;
      if (node.name.text === "setScaleFactor") playerScale = true;
      if (node.name.text === "setWorldView") worldViews = true;
    }
    if(ts.isBinaryExpression(node)&&node.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&node.operatorToken.kind<=ts.SyntaxKind.LastAssignment){
      if(ts.isIdentifier(node.left))writes.add(node.left.text);
    }else if((ts.isPrefixUnaryExpression(node)||ts.isPostfixUnaryExpression(node))&&
      (node.operator===ts.SyntaxKind.PlusPlusToken||node.operator===ts.SyntaxKind.MinusMinusToken)&&ts.isIdentifier(node.operand))
      writes.add(node.operand.text);
    ts.forEachChild(node,collectWrites);
  }
  collectWrites(source);
  function staticAIConstant(name:string,seen=new Set<string>()):unknown {
    if(writes.has(name))throw Error("Native AI condition cannot capture a mutable runtime variable: "+name);
    if(seen.has(name))throw Error("Circular AI condition constant: "+name);
    const initializer=variables.get(name);
    if(!initializer||ts.isFunctionDeclaration(initializer))return undefined;
    seen.add(name);
    function simple(node:ts.Expression):boolean {
      if(ts.isNumericLiteral(node)||ts.isStringLiteral(node)||node.kind===ts.SyntaxKind.TrueKeyword||node.kind===ts.SyntaxKind.FalseKeyword)return true;
      if(ts.isParenthesizedExpression(node))return simple(node.expression);
      if(ts.isIdentifier(node)){const value=staticAIConstant(node.text,seen);return typeof value==="number"||typeof value==="boolean"||typeof value==="string";}
      if(ts.isPrefixUnaryExpression(node))return simple(node.operand);
      if(ts.isBinaryExpression(node))return simple(node.left)&&simple(node.right);
      return false;
    }
    try{return simple(initializer)?evaluate(initializer):undefined;}
    finally{seen.delete(name);}
  }
  function normalizeAI(definition:EntityPlan) {
    if(!definition||typeof definition!=="object")return definition;
    const behaviors=Array.isArray(definition.behaviors)?definition.behaviors:[];
    const states=Object.values(definition.stateMachine?.states??{}).flatMap(state=>Array.isArray(state?.behaviors)?state.behaviors:[]);
    for(const behavior of [...behaviors,...states]) {
      if(behavior&&"when" in behavior&&typeof behavior.when==="function"){
        behavior.when=compileEntityPredicate(behavior.when,staticAIConstant);
      }
    }
    normalizeVisualPredicates(definition, name => {
      const node = variables.get(name);
      if (node && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && isSurface(node.expression.expression) && node.expression.name.text === "property")
        return evaluate(node);
      return staticAIConstant(name);
    });
    return definition;
  }
  function unsupported(node: ts.Node): never {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
    throw Error(
      `Resource definitions require static data (bundled source ${line + 1}:${character + 1}): ${node.getText(source).slice(0, 180)}`,
    );
  }
  const callbacks = new WeakMap<Function, ts.Node>();
  function callback(node: ts.Node, text = node.getText(source)) {
    const placeholder = () => {
      throw Error("Resource callback can only run inside the game");
    };
    Object.defineProperty(placeholder, "toString", { value: () => text });
    callbacks.set(placeholder, node);
    return placeholder;
  }
  function key(name: ts.PropertyName): string {
    if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name))
      return name.text;
    if (ts.isComputedPropertyName(name)) return String(evaluate(name.expression));
    return unsupported(name);
  }
  function array(items: readonly ts.Expression[]): unknown[] {
    const result: unknown[] = [];
    for (const item of items) {
      if (ts.isSpreadElement(item)) {
        const values = evaluate(item.expression);
        if (!Array.isArray(values)) unsupported(item);
        result.push(...values);
      } else result.push(evaluate(item));
    }
    return result;
  }
  function isSurface(expression: ts.Expression) {
    if(ts.isIdentifier(expression))return surfaceImports.has(expression.text);
    return ts.isPropertyAccessExpression(expression)&&expression.name.text==="surface"&&ts.isIdentifier(expression.expression)&&namespaces.get(expression.expression.text)===entityModule;
  }
  function isMotion(expression: ts.Expression) {
    if (ts.isIdentifier(expression)) return motionImports.has(expression.text);
    return ts.isPropertyAccessExpression(expression) && expression.name.text === "motion" &&
      ts.isIdentifier(expression.expression) && namespaces.get(expression.expression.text) === entityModule;
  }
  // Local expressions depend on the current permutation. Module constants keep their shared cache.
  const activeHelpers = new Set<ts.Node>();
  let scope: { root: ts.Expression; locals: ReadonlyMap<string, unknown> } | undefined;
  function evaluateState(root: ts.Expression, locals: ReadonlyMap<string, unknown>) {
    const previous = scope;
    scope = { root, locals };
    try { return evaluate(root); } finally { scope = previous; }
  }
  function evaluate(node: ts.Expression | ts.FunctionDeclaration): unknown {
    if (scope && node.pos >= scope.root.pos && node.end <= scope.root.end) {
      if (ts.isIdentifier(node) && scope.locals.has(node.text)) return scope.locals.get(node.text);
      if (ts.isCallExpression(node)) {
        if (!ts.isIdentifier(node.expression) || scope.locals.has(node.expression.text)) return unsupported(node);
        const name = node.expression.text;
        const helper = variables.get(name);
        if (!helper || writes.has(name) || activeHelpers.has(helper)) return unsupported(node);
        const args = array(node.arguments);
        activeHelpers.add(helper);
        try { return stateFunction(helper, evaluateState, name)(args); }
        finally { activeHelpers.delete(helper); }
      }
      if (ts.isFunctionLike(node)) return unsupported(node);
      return data(node);
    }
    if (cache.has(node)) return cache.get(node);
    if (evaluating.has(node)) throw Error("Circular resource definition: " + node.getText(source));
    evaluating.add(node);
    try {
      const value = data(node);
      cache.set(node, value);
      return value;
    } finally {
      evaluating.delete(node);
    }
  }
  function data(node: ts.Expression | ts.FunctionDeclaration): unknown {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isParenthesizedExpression(node)) return evaluate(node.expression);
    if (ts.isIdentifier(node)) {
      if (node.text === "undefined") return undefined;
      const registry = vanillaImports.get(node.text);
      if (registry) return vanilla[registry];
      if (namespaces.get(node.text) === vanillaModule) return vanilla;
      if(attributeImports.has(node.text))return nativeAttributes;
      if(namespaces.get(node.text)==="@dec-development/rimeweave/attributes")return {nativeAttributes};
      const initializer = variables.get(node.text);
      if (initializer) return evaluate(initializer);
      return unsupported(node);
    }
    if (ts.isArrowFunction(node) && ts.isPropertyAssignment(node.parent) &&
        ts.isObjectLiteralExpression(node.parent.parent) && ts.isCallExpression(node.parent.parent.parent) &&
        registration(node.parent.parent.parent.expression) === "defineLootTable" &&
        ["drops", "pools"].includes(key(node.parent.name))) {
      if (node.parameters.length || ts.isBlock(node.body)) return unsupported(node);
      const body = node.body;
      return () => evaluate(body);
    }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node))
      return callback(node);
    if (ts.isArrayLiteralExpression(node)) return array(node.elements);
    if (ts.isObjectLiteralExpression(node)) {
      const value: Record<string, unknown> = {};
      for (const property of node.properties) {
        if (ts.isSpreadAssignment(property)) {
          Object.assign(value, evaluate(property.expression));
        } else if (ts.isPropertyAssignment(property))
          value[key(property.name)] = evaluate(property.initializer);
        else if (ts.isShorthandPropertyAssignment(property))
          value[property.name.text] = evaluate(property.name);
        else if (ts.isMethodDeclaration(property) && property.body) {
          const body = `function(${property.parameters.map((parameter) => parameter.getText(source)).join(",")}) ${property.body.getText(source)}`;
          value[key(property.name)] = callback(property, body);
        } else unsupported(property);
      }
      return value;
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const base = evaluate(node.expression);
      if (base === null || typeof base !== "object") return unsupported(node);
      const name = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : String(evaluate(node.argumentExpression));
      if (!Object.hasOwn(base, name)) return unsupported(node);
      return (base as Record<string, unknown>)[name];
    }
    if (ts.isTemplateExpression(node))
      return (
        node.head.text +
        node.templateSpans
          .map((span) => String(evaluate(span.expression)) + span.literal.text)
          .join("")
      );
    if (ts.isPrefixUnaryExpression(node)) {
      const value = evaluate(node.operand);
      if (node.operator === ts.SyntaxKind.ExclamationToken) return !value;
      if (typeof value === "number" && node.operator === ts.SyntaxKind.MinusToken) return -value;
      if (typeof value === "number" && node.operator === ts.SyntaxKind.PlusToken) return value;
    }
    if (ts.isConditionalExpression(node))
      return evaluate(evaluate(node.condition) ? node.whenTrue : node.whenFalse);
    if (ts.isBinaryExpression(node)) {
      const left = evaluate(node.left), operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return left && evaluate(node.right);
      if (operator === ts.SyntaxKind.BarBarToken) return left || evaluate(node.right);
      const right = evaluate(node.right);
      if (operator === ts.SyntaxKind.EqualsEqualsEqualsToken) return left === right;
      if (operator === ts.SyntaxKind.ExclamationEqualsEqualsToken) return left !== right;
      if (
        operator === ts.SyntaxKind.PlusToken &&
        (typeof left === "string" || typeof right === "string")
      )
        return String(left) + String(right);
      if (typeof left === "number" && typeof right === "number") {
        switch (operator) {
          case ts.SyntaxKind.LessThanToken: return left < right;
          case ts.SyntaxKind.LessThanEqualsToken: return left <= right;
          case ts.SyntaxKind.GreaterThanToken: return left > right;
          case ts.SyntaxKind.GreaterThanEqualsToken: return left >= right;
          case ts.SyntaxKind.PlusToken:
            return left + right;
          case ts.SyntaxKind.MinusToken:
            return left - right;
          case ts.SyntaxKind.AsteriskToken:
            return left * right;
          case ts.SyntaxKind.SlashToken:
            return left / right;
          case ts.SyntaxKind.PercentToken:
            return left % right;
          case ts.SyntaxKind.AsteriskAsteriskToken:
            return left ** right;
        }
      }
    }
    if (ts.isCallExpression(node)) {
      const callee=node.expression;
      const worldName=ts.isIdentifier(callee)?worldImports.get(callee.text):ts.isPropertyAccessExpression(callee)&&ts.isIdentifier(callee.expression)&&namespaces.get(callee.expression.text)===worldModule?callee.name.text:undefined;
      if(worldName&&Object.hasOwn(factories,worldName)){
        const factory=factories[worldName as keyof typeof factories] as (...args:unknown[])=>unknown;
        const args = array(node.arguments);
        if ((worldName === "box" || worldName === "ore" || worldName === "scatter") && typeof args[0] === "object" && args[0]) {
          const local = (args[0] as { id: string }).id;
          references.push({ kind: "blockRef", id: local });
          args[0] = c.id + ":" + local;
        }
        return factory(...args);
      }
      const method = creativeMethod(callee);
      if (method) {
        const factory = creative[method] as (...args: unknown[]) => unknown;
        const result = factory(...array(node.arguments));
        if (method === "arrange") arrangements.push(result as ReturnType<typeof creative.arrange>);
        return result;
      }
      const uiName = ts.isIdentifier(callee) ? uiImports.get(callee.text) :
        ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && uiNamespaces.has(callee.expression.text) ? callee.name.text : undefined;
      if(ts.isPropertyAccessExpression(callee)&&isSurface(callee.expression)&&Object.hasOwn(surface,callee.name.text)){
        const factory=surface[callee.name.text as keyof typeof surface] as (...args:unknown[])=>unknown;
        return factory(...array(node.arguments));
      }
      if (ts.isPropertyAccessExpression(callee) && isMotion(callee.expression) && Object.hasOwn(motion,callee.name.text)) {
        const factory = motion[callee.name.text as keyof typeof motion] as (...args: unknown[]) => unknown;
        return factory(...array(node.arguments));
      }
      // A component passed directly as render must be created inside the UI evaluator.
      // Serializing the SDK wrapper would lose the user's function and its imports.
      if (uiName === "component") return callback(node);
      if (uiName && Object.hasOwn(uiFactories, uiName)) {
        const factory = uiFactories[uiName as keyof typeof uiFactories] as (...args: unknown[]) => unknown;
        const args = array(node.arguments);
        if (uiName === "DragPath") {
          const path = args[0] as ui.DragPathOptions;
          if (typeof path.dot === "function") args[0] = {
            ...path,
            dot: compileRender(path.dot),
          };
        }
        if (uiName === "defineContainerScreen") {
          const screen = args[0] as ui.ContainerScreen;
          if (screen.render) args[0] = { ...screen, render: compileRender(screen.render) };
        }
        return factory(...args);
      }
      if(ts.isPropertyAccessExpression(callee)&&isAI(callee.expression)&&Object.hasOwn(ai,callee.name.text)){
        const factory=ai[callee.name.text as keyof typeof ai] as (...args:unknown[])=>unknown;
        return factory(...array(node.arguments));
      }
      let declaration = registration(node.expression);
      if (declaration) {
        const args = array(node.arguments);
        if (declaration === "item" || declaration === "block" || declaration === "entity") {
          if (args.length !== 2) return unsupported(node);
          const definition = objectDefinition(declaration, args[0] as string, args[1] as object);
          if (declaration === "block") compileStateViews(definition, callbacks, evaluateState);
          args.splice(0, 2, definition);
          declaration = declaration === "item" ? "defineItem" : declaration === "block" ? "defineBlock" : "defineEntity";
        }
        if (declaration === "itemRef" || declaration === "blockRef" || declaration === "entityRef" || declaration === "projectileRef") {
          const [id] = args;
          if (declaration === "itemRef" && args.length === 2) {
            const owner = args[1];
            if (typeof id !== "string" || !/^[a-z0-9_]+$/.test(id) || typeof owner !== "string" ||
                !Object.hasOwn(c.dependencies ?? {}, owner)) throw Error("Invalid dependency item: " + owner + ":" + id);
            return owner + ":" + id;
          }
          if (typeof id !== "string" || args.length !== 1) return unsupported(node);
          references.push({ kind: declaration, id });
          return { id };
        }
        if (declaration === "defineFog") {
          const fog = args[0] as gen.Fog;
          if (args.length !== 1 || !fog?.air || !/^[a-z0-9_]+$/.test(fog.id)) return unsupported(node);
          if (fogs.some(other => other.id === fog.id)) throw Error("Duplicate fog: " + fog.id);
          fogs.push(fog);
          return fog;
        }
        if (declaration === "defineSpawn") {
          const definition = args[0] as SpawnDefinition;
          if (args.length !== 1 || !definition?.rules?.length) return unsupported(node);
          spawning.push(definition);
          return definition;
        }
        if (declaration === "defineOre" || declaration === "defineFeature" || declaration === "defineStructures") {
          const [value] = args;
          if (args.length !== 1 || !value || typeof value !== "object" || Array.isArray(value)) return unsupported(node);
          if (declaration === "defineOre") ores.push(value as gen.OreFeature);
          else if (declaration === "defineFeature") features.push(value as gen.BlockFeature);
          else structures.push(value as Partial<gen.StructureDefinitions>);
          return value;
        }
        if (declaration === "defineLandmarks") {
          const set = gen.defineLandmarks(...args as Parameters<typeof gen.defineLandmarks>);
          landmarks.push(set);
          return set;
        }
        if(declaration==="defineDimension"){
          const world=gen.defineDimension(...args as Parameters<typeof gen.defineDimension>);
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
          const screen = ui.defineScreen(render
            ? { id: options.id, title: options.title, render: () => render({}) }
            : options);
          huds.add(screen as unknown as HudDefinition);
          return screen;
        }
        if(declaration==="defineHud") {
          const hud=args[0] as HudDefinition;
          const compiled=hud.render?{...hud,render:compileRender(hud.render)}:hud;
          const interactive = hud.onPointer
            ? { ...compiled, onPointer: compileHudPointer(hud.onPointer, source, variables, uiImports, uiNamespaces) }
            : compiled;
          huds.add(interactive);
          return interactive;
        }
        if (declaration === "defineBlock" || declaration === "defineItem" || declaration === "defineProjectile") {
          const value: Record<string, unknown> = { ...args[0] as object };
          if (declaration !== "defineProjectile") creativeSequence.push(value.id as string);
          const kind = declaration === "defineBlock" ? "block" : declaration === "defineItem" ? "item" : "projectile";
          const qualify = (ref: string | { readonly id: string }) => typeof ref === "string" ? ref : c.id + ":" + ref.id;
          if (kind === "block") {
            const block = args[0] as Parameters<typeof import("../../sdk/block.mts").defineBlock>[0];
            if (block.support) {
              const { blocks, upper } = block.support;
              const supportId = (ref: string | { readonly id: string }) => qualify(ref === "self" ? block : ref);
              value.support = {
                ...block.support,
                blocks: blocks?.map(supportId),
                upper: upper && { ...upper, block: supportId(upper.block) },
              };
            }
          }
          if (kind === "item") {
            const item = args[0] as Parameters<typeof import("../../sdk/item.mts").defineItem>[0];
            if (item.repair) value.repair = {
              items: item.repair.items.map(qualify),
              rates: item.repair.rates?.map(rate => ({ ...rate, items: rate.items.map(qualify) })),
            };
            if (item.craftRemainder !== undefined) {
              value.craftRemainder = item.craftRemainder.id;
              references.push({ kind: "itemRef", id: item.craftRemainder.id });
            }
            if (typeof item.blockPlacer === "object") value.blockPlacer = qualify(item.blockPlacer);
            if (item.entityPlacer) {
              const { entity, useOn, dispenseOn } = item.entityPlacer;
              value.entityPlacer = {
                entity: qualify(entity),
                useOn: useOn?.map(qualify),
                dispenseOn: dispenseOn?.map(qualify),
              };
            }
            const overrides = item.tool?.effectiveAgainst;
            if (Array.isArray(overrides)) {
              value.tool = {
                ...item.tool,
                effectiveAgainst: Object.fromEntries(overrides.map(([block, speed]) => [qualify(block), speed])),
              };
            }
            if (typeof item.projectile === "object") value.projectile = item.projectile.id;
          }
          const hooks = scriptHooks(kind, value);
          if (Object.keys(hooks).length) value.events = hooks;
          if (kind === "block" && value.states && Object.hasOwn(value.states, "rw_view"))
            throw Error("Reserved native block property rw_view: " + value.id);
          if (value.data !== undefined) {
            if (kind === "projectile") throw Error("Projectile data is unsupported: " + value.id);
            if (!value.data || typeof value.data !== "object" || Array.isArray(value.data) ||
              Object.entries(value.data).some(([k,v]) => !/^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/.test(k) ||
                !(typeof v === "boolean" || typeof v === "string" || Number.isFinite(v))))
              throw Error("Expected scalar data defaults: " + value.id);
            if (kind === "block") {
              value.blockEntity = { initialData: value.data };
            } else {
              if (value.maxStackSize !== undefined && value.maxStackSize !== 1)
                throw Error("Item data requires maxStackSize 1: " + value.id);
              value.maxStackSize = 1;
            }
          }
          if (kind === "block") {
            if (value.onTick) value.tickInterval ??= 1;
            if (value.render) {
              const views = blockViews(callbacks.get(value.render as Function), evaluate);
              applyViews(value as unknown as BlockPlan, views);
              value.events = { onPlace: () => {}, ...value.events as object };
            }
            blocks.add(value as unknown as BlockPlan);
          } else if (kind === "item") {
            if (value.cooldown !== undefined) {
              const use = value.use as ItemPlan["use"];
              value.use = { ...use, cooldownTicks: value.cooldown };
            }
            items.add(value as unknown as ItemPlan);
          } else projectiles.add(value as unknown as ProjectilePlan);
          return args[0];
        }
        if(declaration==="definePlayerAnimation"){
          const animation=definePlayerAnimation(args[0] as string,args[1] as PlayerAnimation["clip"]);
          normalizeVisualPredicates(playerAnimationEntity([animation]),staticAIConstant);
          playerAnimations.add(animation);return animation;
        }
        if(declaration==="defineAttribute") { attributes.add(args[0] as AttributeDefinition);return args[0]; }
        if(declaration==="defineEffect") { effects.add(args[0] as EffectDefinition);return args[0]; }
        if(declaration==="defineEnchantment") { enchantments.add(args[0] as EnchantmentDefinition);return args[0]; }
        if(declaration==="defineDamageType") { damageTypes.add(args[0] as DamageTypeDefinition);return args[0]; }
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
        const definitions = args.map(arg => normalizeAI(lowerEntityActions(arg as Parameters<typeof lowerEntityActions>[0], c.id)));
        for (const definition of definitions) entities.add(definition);
        return declaration === "defineEntity" ? definitions[0] : definitions;
      }
    }
    return unsupported(node);
  }

  function visit(node: ts.Node, conditional: boolean) {
    const registrationKind = ts.isCallExpression(node) ? registration(node.expression) : undefined;
    // A local reference constructed by an event handler identifies an existing object.
    // It does not register one. Still walk its arguments for actual declarations.
    const runtimeReference = conditional && registrationKind?.endsWith("Ref");
    if (ts.isCallExpression(node) && !runtimeReference && (registrationKind || creativeMethod(node.expression) === "arrange")) {
      if (conditional)
        throw Error(
          "Resource definitions must be declared in a statically imported module, outside runtime callbacks: " +
            node.getText(source).slice(0, 150),
        );
      evaluate(node);
    }
    // Only the right operand of a short-circuit expression is conditional.
    if (ts.isBinaryExpression(node)) {
      switch (node.operatorToken.kind) {
        case ts.SyntaxKind.AmpersandAmpersandToken:
        case ts.SyntaxKind.BarBarToken:
        case ts.SyntaxKind.QuestionQuestionToken:
        case ts.SyntaxKind.AmpersandAmpersandEqualsToken:
        case ts.SyntaxKind.BarBarEqualsToken:
        case ts.SyntaxKind.QuestionQuestionEqualsToken:
          visit(node.left, conditional);
          visit(node.right, true);
          return;
      }
    }
    const nested =
      conditional ||
      ts.isFunctionLike(node) ||
      ts.isIfStatement(node) ||
      ts.isIterationStatement(node, false) ||
      ts.isConditionalExpression(node) ||
      ts.isSwitchStatement(node);
    ts.forEachChild(node, (child) => visit(child, nested));
  }
  const creativeSequence: string[] = [];
  visit(source, false);
  const worldgen = collectWorldgen(ores, features, structures);
  const registered = { itemRef: items, blockRef: blocks, entityRef: entities, projectileRef: projectiles };
  for (const { kind, id } of references) {
    if (![...registered[kind]].some(definition => definition.id === id))
      throw Error("Unregistered " + kind + ": " + id);
  }
  const entries = new Map([...blocks, ...items].map(member => [member.id, member]));
  for (const {destination, ids} of arrangements) {
    if (!ids.length) throw Error("Empty creative arrangement");
    ids.forEach((id, rank) => {
      const member = entries.get(id);
      if (!member) throw Error("Unregistered creative member: " + id);
      if (member.creative !== undefined) throw Error("Duplicate creative placement: " + id);
      Object.assign(member, { creative: creative.at(destination, rank) });
    });
  }
  return { ...(landmarks.length ? { landmarks } : {}), ...(fogs.length ? { fogs } : {}), ...(spawning.length ? { spawning } : {}), ...(worldgen ? { worldgen } : {}), ...(dimensions.size?{dimensions:[...dimensions]}:{}), ...([...blocks, ...items].some(entry => entry.creative !== undefined) ? { creativeSequence } : {}), ...(choices ? {choices:true} : {}), ...(playerScale ? {playerScale:true} : {}), ...(worldViews ? {worldViews:true} : {}), ...(rendering ? { rendering } : {}), huds:[...huds], playerAnimations:[...playerAnimations], entities: [...entities], particles: [...particles], blocks:[...blocks], items:[...items], projectiles:[...projectiles],recipes:[...recipes],lootTables:[...lootTables],damageTypes:[...damageTypes],attributes:[...attributes],effects:[...effects],enchantments:[...enchantments] };
}
