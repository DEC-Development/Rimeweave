import { build } from "esbuild";
import ts from "typescript";
import type { EntityDefinition } from "../../sdk/entity.mts";
import type { BlockDefinition } from "../../sdk/block.mts";
import type { ItemDefinition } from "../../sdk/item.mts";
import type { ParticleEffect, ParticleId, ParticleVariables } from "../../sdk/particles.mts";
import type { Config } from "../project/types.mts";
import { particleCaptures } from "./particles/captures.mts";

export interface Declarations {
  entities: EntityDefinition[];
  particles: ParticleEffect<ParticleId, ParticleVariables>[];
  blocks: BlockDefinition[];
  items: ItemDefinition[];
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

type DeclarationKind = "defineEntity" | "defineEntities" | "defineParticle" | "defineBlock" | "defineItem";
const entityModule = "@dec-development/rimeweave/entity";
const particleModule = "@dec-development/rimeweave/particles";
const blockModule = "@dec-development/rimeweave/block", itemModule = "@dec-development/rimeweave/item";

/** Collect resource declarations from the application module graph without executing gameplay code. */
export async function discoverDeclarations(c: Config): Promise<Declarations> {
  const result = await build({
    entryPoints: [c.entry],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    treeShaking: false,
    logLevel: "silent",
    external: ["@dec-development/rimeweave", "@dec-development/rimeweave/*", "@minecraft/*"],
    plugins:[particleCaptures(c,"compile")],
  });
  const source = ts.createSourceFile(
    "project-declarations.js",
    result.outputFiles[0].text,
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.JS,
  );
  const direct = new Map<string, DeclarationKind>(),
    namespaces = new Map<string, string>();
  const variables = new Map<string, ts.Expression | ts.FunctionDeclaration>();
  const cache = new Map<ts.Node, unknown>(),
    evaluating = new Set<ts.Node>();
  const entities = new Set<EntityDefinition>(),
    particles = new Set<ParticleEffect<ParticleId, ParticleVariables>>();
  const blocks = new Set<BlockDefinition>(), items = new Set<ItemDefinition>();

  function kind(module: string, name: string): DeclarationKind | undefined {
    if (module === entityModule && (name === "defineEntity" || name === "defineEntities"))
      return name;
    if (module === particleModule && name === "defineParticle") return name;
    if (module === blockModule && name === "defineBlock") return name;
    if (module === itemModule && name === "defineItem") return name;
  }
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const module = statement.moduleSpecifier.text,
        bindings = statement.importClause?.namedBindings;
      if (![entityModule,particleModule,blockModule,itemModule].includes(module)) continue;
      if (bindings && ts.isNamespaceImport(bindings)) namespaces.set(bindings.name.text, module);
      if (bindings && ts.isNamedImports(bindings))
        for (const binding of bindings.elements) {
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

  function unsupported(node: ts.Node): never {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
    throw Error(
      `Resource definitions require static data (bundled source ${line + 1}:${character + 1}): ${node.getText(source).slice(0, 180)}`,
    );
  }
  function callback(node: ts.Node, text = node.getText(source)) {
    const placeholder = () => {
      throw Error("Resource callback can only run inside the game");
    };
    Object.defineProperty(placeholder, "toString", { value: () => text });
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
  function evaluate(node: ts.Expression | ts.FunctionDeclaration): unknown {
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
      const initializer = variables.get(node.text);
      if (initializer) return evaluate(initializer);
      return unsupported(node);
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
    if (ts.isBinaryExpression(node)) {
      const left = evaluate(node.left),
        right = evaluate(node.right),
        operator = node.operatorToken.kind;
      if (
        operator === ts.SyntaxKind.PlusToken &&
        (typeof left === "string" || typeof right === "string")
      )
        return String(left) + String(right);
      if (typeof left === "number" && typeof right === "number") {
        switch (operator) {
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
      const declaration = registration(node.expression);
      if (declaration) {
        const args = array(node.arguments);
        if (declaration === "defineParticle") {
          if (args.length !== 3) return unsupported(node);
          const effect = { id: args[0], variables: args[1], definition: args[2] } as ParticleEffect<
            ParticleId,
            ParticleVariables
          >;
          particles.add(effect);
          return effect;
        }
        if(declaration==="defineBlock") { blocks.add(args[0] as BlockDefinition); return args[0]; }
        if(declaration==="defineItem") { items.add(args[0] as ItemDefinition); return args[0]; }
        const definitions = declaration === "defineEntities" ? args : [args[0]];
        for (const definition of definitions) entities.add(definition as EntityDefinition);
        return declaration === "defineEntity" ? args[0] : args;
      }
    }
    return unsupported(node);
  }

  function visit(node: ts.Node, conditional: boolean) {
    if (ts.isCallExpression(node) && registration(node.expression)) {
      if (conditional)
        throw Error(
          "Resource definitions must be declared in a statically imported module, outside runtime callbacks: " +
            node.getText(source).slice(0, 150),
        );
      evaluate(node);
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
  visit(source, false);
  return { entities: [...entities], particles: [...particles], blocks:[...blocks], items:[...items] };
}
