import * as vanilla from "../../../sdk/vanilla.mts";
import { creative } from "../../../sdk/creative.mts";
import ts from "typescript";
export const worldModule = "@dec-development/rimeweave/worldgen";
export const vanillaModule = "@dec-development/rimeweave/vanilla";
const uiModule = "@dec-development/rimeweave/ui";
const entityModule = "@dec-development/rimeweave/entity";

// The module and exported name together identify a registration, even after aliasing.
const declarations = {
  "@dec-development/rimeweave/block": ["block", "defineBlock"],
  "@dec-development/rimeweave/item": ["item", "defineItem", "defineProjectile"],
  [entityModule]: ["entity", "defineEntity", "defineEntities", "definePlayerAnimation"],
  "@dec-development/rimeweave/resource": ["itemRef", "blockRef", "entityRef", "projectileRef"],
  "@dec-development/rimeweave/spawning": ["defineSpawn"],
  [worldModule]: [
    "defineFog",
    "defineLandmarks",
    "defineDimension",
    "defineOre",
    "defineFeature",
    "defineStructures",
  ],
  "@dec-development/rimeweave/particles": ["defineParticle"],
  "@dec-development/rimeweave/attributes": ["defineAttribute"],
  "@dec-development/rimeweave/effects": ["defineEffect"],
  "@dec-development/rimeweave/enchantments": ["defineEnchantment"],
  "@dec-development/rimeweave/combat": ["defineDamageType"],
  "@dec-development/rimeweave/recipe": ["defineRecipe"],
  "@dec-development/rimeweave/loot": ["defineLootTable"],
  [uiModule]: ["defineHud", "defineScreen"],
} as const;
export type DeclarationKind = (typeof declarations)[keyof typeof declarations][number];
export type ReferenceKind = (typeof declarations)["@dec-development/rimeweave/resource"][number];
function kind(module: string, name: string): DeclarationKind | undefined {
  if (module === uiModule && name === "definePlayerHud") return "defineHud";
  if (!Object.hasOwn(declarations, module)) return;
  return declarations[module as keyof typeof declarations].find((candidate) => candidate === name);
}
export type ModuleSymbols = ReturnType<typeof analyzeModule>;
export function analyzeModule(source: ts.SourceFile) {
  let rendering = false,
    choices = false,
    worldViews = false,
    playerScale = false;

  const worldImports = new Map<string, string>();
  const creativeImports = new Set<string>();
  const creativeModule = "@dec-development/rimeweave/creative";
  const surfaceImports = new Set<string>(),
    motionImports = new Set<string>(),
    aiImports = new Set<string>(),
    attributeImports = new Set<string>();
  const uiImports = new Map<string, string>(),
    uiNamespaces = new Set<string>();
  const direct = new Map<string, DeclarationKind>(),
    namespaces = new Map<string, string>();
  const variables = new Map<string, ts.Expression | ts.FunctionDeclaration>();

  const vanillaImports = new Map<string, keyof typeof vanilla>();

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const module = statement.moduleSpecifier.text,
        bindings = statement.importClause?.namedBindings;
      if (module === "@dec-development/rimeweave/render") rendering = true;
      if (module === creativeModule && bindings) {
        if (ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, module);
        else
          for (const binding of bindings.elements)
            if ((binding.propertyName ?? binding.name).text === "creative")
              creativeImports.add(binding.name.text);
        continue;
      }
      if (module === worldModule && bindings && ts.isNamedImports(bindings))
        for (const b of bindings.elements)
          worldImports.set(b.name.text, (b.propertyName ?? b.name).text);
      if (module !== vanillaModule && !Object.hasOwn(declarations, module)) continue;
      if (module === uiModule && bindings) {
        if (ts.isNamespaceImport(bindings)) uiNamespaces.add(bindings.name.text);
        else if (ts.isNamedImports(bindings))
          for (const binding of bindings.elements)
            uiImports.set(binding.name.text, (binding.propertyName ?? binding.name).text);
      }

      if (bindings && ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, module);
      if (bindings && ts.isNamedImports(bindings))
        for (const binding of bindings.elements) {
          if (module === entityModule && (binding.propertyName ?? binding.name).text === "surface")
            surfaceImports.add(binding.name.text);
          if (module === entityModule && (binding.propertyName ?? binding.name).text === "motion")
            motionImports.add(binding.name.text);
          if (module === entityModule && (binding.propertyName ?? binding.name).text === "ai")
            aiImports.add(binding.name.text);
          if (module === vanillaModule) {
            const name = (binding.propertyName ?? binding.name).text;
            if (Object.hasOwn(vanilla, name))
              vanillaImports.set(binding.name.text, name as keyof typeof vanilla);
          }
          if (
            module === "@dec-development/rimeweave/attributes" &&
            (binding.propertyName ?? binding.name).text === "nativeAttributes"
          )
            attributeImports.add(binding.name.text);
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
    if (!ts.isPropertyAccessExpression(callee) || !Object.hasOwn(creative, callee.name.text))
      return;
    const owner = callee.expression;
    if (
      (ts.isIdentifier(owner) && creativeImports.has(owner.text)) ||
      (ts.isPropertyAccessExpression(owner) &&
        owner.name.text === "creative" &&
        ts.isIdentifier(owner.expression) &&
        namespaces.get(owner.expression.text) === creativeModule)
    )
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

  function isAI(expression: ts.Expression, seen = new Set<ts.Node>()): boolean {
    if (seen.has(expression)) return false;
    seen.add(expression);
    if (ts.isIdentifier(expression)) {
      if (aiImports.has(expression.text)) return true;
      const local = variables.get(expression.text);
      return !!local && !ts.isFunctionDeclaration(local) && isAI(local, seen);
    }
    return (
      ts.isPropertyAccessExpression(expression) &&
      expression.name.text === "ai" &&
      ts.isIdentifier(expression.expression) &&
      namespaces.get(expression.expression.text) === entityModule
    );
  }
  const writes = new Set<string>();
  function collectWrites(node: ts.Node) {
    if (ts.isPropertyAccessExpression(node)) {
      if (node.name.text === "openChoices") choices = true;
      if (node.name.text === "setScaleFactor") playerScale = true;
      if (node.name.text === "setWorldView") worldViews = true;
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      if (ts.isIdentifier(node.left)) writes.add(node.left.text);
    } else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken) &&
      ts.isIdentifier(node.operand)
    )
      writes.add(node.operand.text);
    ts.forEachChild(node, collectWrites);
  }
  collectWrites(source);

  function isSurface(expression: ts.Expression) {
    if (ts.isIdentifier(expression)) return surfaceImports.has(expression.text);
    return (
      ts.isPropertyAccessExpression(expression) &&
      expression.name.text === "surface" &&
      ts.isIdentifier(expression.expression) &&
      namespaces.get(expression.expression.text) === entityModule
    );
  }
  function isMotion(expression: ts.Expression) {
    if (ts.isIdentifier(expression)) return motionImports.has(expression.text);
    return (
      ts.isPropertyAccessExpression(expression) &&
      expression.name.text === "motion" &&
      ts.isIdentifier(expression.expression) &&
      namespaces.get(expression.expression.text) === entityModule
    );
  }

  return {
    source,
    variables,
    writes,
    namespaces,
    worldImports,
    uiImports,
    uiNamespaces,
    vanillaImports,
    attributeImports,
    registration,
    creativeMethod,
    isAI,
    isSurface,
    isMotion,
    rendering,
    choices,
    playerScale,
    worldViews,
  };
}
