import ts from "typescript";
import { readFileSync } from "node:fs";
import { dirname, relative, isAbsolute } from "node:path";
import type { Plugin } from "esbuild";
import type { Config } from "../../project/types.mts";

const moduleName = "@dec-development/rimeweave/particles";
export const captureMarker = "__rimeweaveCapturedParticleValue";

/** Lift free numeric reads into per-emitter data, retaining TypeScript source maps. */
export function particleCaptures(c: Config, mode: "compile" | "runtime"): Plugin {
  return {
    name: `particle-captures-${mode}`,
    setup(build) {
      build.onLoad({ filter: /\.[cm]?ts$/, namespace: "file" }, (args) => {
        const rel = relative(c.root, args.path);
        if (rel.startsWith("..") || isAbsolute(rel) || rel.split(/[\\/]/).includes("node_modules"))
          return;
        const source = readFileSync(args.path, "utf8");
        if (!source.includes(moduleName)) return;
        const transformed = ts.transpileModule(source, {
          fileName: args.path,
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2020,
            inlineSourceMap: true,
            inlineSources: true,
          },
          transformers: { before: [(context) => (file) => transformCaptures(context, file, mode)] },
        });
        return { contents: transformed.outputText, loader: "js", resolveDir: dirname(args.path) };
      });
    },
  };
}

function transformCaptures(
  context: ts.TransformationContext,
  file: ts.SourceFile,
  mode: "compile" | "runtime",
) {
  const factory = context.factory,
    direct = new Set<string>(),
    namespaces = new Set<string>();
  const constants = new Map<string, ts.Expression>(),
    initializers = new Map<string, ts.Expression>();
  for (const statement of file.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === moduleName
    ) {
      const bindings = statement.importClause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
      if (bindings && ts.isNamedImports(bindings))
        for (const binding of bindings.elements) {
          if (
            (binding.propertyName ?? binding.name).text === "defineParticle" &&
            !binding.isTypeOnly
          )
            direct.add(binding.name.text);
        }
    }
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
        initializers.set(declaration.name.text, declaration.initializer);
        if (statement.declarationList.flags & ts.NodeFlags.Const) {
          const value = declaration.initializer;
          if (
            ts.isNumericLiteral(value) ||
            (ts.isPrefixUnaryExpression(value) &&
              [ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken].includes(value.operator) &&
              ts.isNumericLiteral(value.operand))
          )
            constants.set(declaration.name.text, value);
        }
      }
  }
  if (!direct.size && !namespaces.size) return file;
  const replacements = new Map<ts.Node, ts.Node>(),
    append = new Map<ts.CallExpression, ts.Expression>();
  function isDefinition(node: ts.CallExpression) {
    const callee = node.expression;
    return (
      (ts.isIdentifier(callee) && direct.has(callee.text)) ||
      (ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        namespaces.has(callee.expression.text) &&
        callee.name.text === "defineParticle")
    );
  }
  function analyze(definition: ts.CallExpression) {
    const argument = definition.arguments[2];
    const spec = argument && ts.isIdentifier(argument) ? initializers.get(argument.text) : argument;
    if (!spec) return;
    const captures = new Map<string, { name: string; value: ts.Expression }>();
    function lift(node: ts.Expression) {
      const text = node.getText(file);
      let capture = captures.get(text);
      if (!capture) {
        capture = { name: `rw_capture_${captures.size}`, value: node };
        captures.set(text, capture);
      }
      if (mode === "compile")
        replacements.set(
          node,
          factory.createCallExpression(factory.createIdentifier(captureMarker), undefined, [
            factory.createStringLiteral(capture.name),
          ]),
        );
    }
    function analyzeCallback(
      callback: ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration,
    ) {
      const locals = new Set<string>();
      function bind(name: ts.BindingName) {
        if (ts.isIdentifier(name)) locals.add(name.text);
        else
          for (const element of name.elements) if (ts.isBindingElement(element)) bind(element.name);
      }
      for (const parameter of callback.parameters) bind(parameter.name);
      let body = callback.body;
      if (!body) return;
      if (ts.isBlock(body)) {
        if (
          body.statements.length !== 1 ||
          !ts.isReturnStatement(body.statements[0]) ||
          !body.statements[0].expression
        )
          return;
        body = body.statements[0].expression;
      }
      function root(node: ts.Expression): string | undefined {
        if (ts.isIdentifier(node)) return node.text;
        if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
          return root(node.expression);
      }
      function dependsOnContext(node: ts.Node): boolean {
        if (ts.isIdentifier(node) && locals.has(node.text)) return true;
        if (ts.isPropertyAccessExpression(node)) return dependsOnContext(node.expression);
        return (
          ts.forEachChild(node, (child) => (dependsOnContext(child) ? true : undefined)) === true
        );
      }
      function visit(node: ts.Node) {
        if (ts.isCallExpression(node)) {
          for (const argument of node.arguments) visit(argument);
          return;
        }
        if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
          const name = root(node);
          if (name && !locals.has(name) && name !== "Math" && !dependsOnContext(node)) lift(node);
          return;
        }
        if (ts.isIdentifier(node)) {
          if (locals.has(node.text) || node.text === "Math" || node.text === "undefined") return;
          const constant = constants.get(node.text);
          if (constant) {
            if (mode === "compile") {
              const copy = ts.isNumericLiteral(constant)
                ? factory.createNumericLiteral(constant.text)
                : ts.isPrefixUnaryExpression(constant) && ts.isNumericLiteral(constant.operand)
                  ? factory.createPrefixUnaryExpression(
                      constant.operator,
                      factory.createNumericLiteral(constant.operand.text),
                    )
                  : constant;
              replacements.set(node, copy);
            }
          } else lift(node);
          return;
        }
        ts.forEachChild(node, visit);
      }
      visit(body);
    }
    function callbacks(node: ts.Node) {
      if (
        ts.isArrowFunction(node) ||
        ts.isFunctionExpression(node) ||
        ts.isMethodDeclaration(node)
      ) {
        analyzeCallback(node);
        return;
      }
      ts.forEachChild(node, callbacks);
    }
    callbacks(spec);
    if (mode === "runtime" && captures.size) {
      const fields = [...captures.values()].map((capture) =>
        factory.createPropertyAssignment(capture.name, capture.value),
      );
      append.set(
        definition,
        factory.createArrowFunction(
          undefined,
          undefined,
          [],
          undefined,
          factory.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
          factory.createParenthesizedExpression(factory.createObjectLiteralExpression(fields)),
        ),
      );
    }
  }
  function find(node: ts.Node) {
    if (ts.isCallExpression(node) && isDefinition(node)) analyze(node);
    ts.forEachChild(node, find);
  }
  find(file);
  function rewrite(node: ts.Node): ts.VisitResult<ts.Node> {
    const replacement = replacements.get(node);
    if (replacement) return ts.setTextRange(replacement, node);
    if (ts.isCallExpression(node) && append.has(node))
      return factory.updateCallExpression(node, node.expression, node.typeArguments, [
        ...node.arguments,
        append.get(node)!,
      ]);
    return ts.visitEachChild(node, rewrite, context);
  }
  return ts.visitNode(file, rewrite) as ts.SourceFile;
}
