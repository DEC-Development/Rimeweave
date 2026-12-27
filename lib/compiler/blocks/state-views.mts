import ts from "typescript";
import type { BlockStates, BlockStateValue, BlockView, BlockVariant } from "../../../sdk/block.mts";
import { stateCombinations } from "./states.mts";

type State = Record<string, BlockStateValue>;
type Evaluate = (node: ts.Expression, locals: ReadonlyMap<string, unknown>) => unknown;

/** Interpret a finite view using the declaration evaluator. Never invoke user scripts. */
export function stateFunction(node: ts.Node | undefined, evaluate: Evaluate, id: string) {
  if (!node || !(ts.isArrowFunction(node) || ts.isFunctionExpression(node) ||
      ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node)) || !node.body ||
      node.parameters.some(p => !ts.isIdentifier(p.name) || p.initializer || p.dotDotDotToken))
    throw Error("Expected a block state expression for " + id);
  const names = node.parameters.map(p => (p.name as ts.Identifier).text);
  const body = node.body;
  return (args: readonly unknown[]) => {
    const locals = new Map(names.map((name, i) => [name, args[i]]));
    if (!ts.isBlock(body)) return evaluate(body, locals);
    for (const statement of body.statements) {
      if (ts.isReturnStatement(statement) && statement.expression)
        return evaluate(statement.expression, locals);
      if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const))
        throw Error(`Block ${id} expects local constants and a return expression`);
      for (const declaration of statement.declarationList.declarations) {
        if (!declaration.initializer) throw Error("Missing block view initializer: " + id);
        const value = evaluate(declaration.initializer, locals);
        if (ts.isIdentifier(declaration.name)) locals.set(declaration.name.text, value);
        else if (ts.isArrayBindingPattern(declaration.name) && Array.isArray(value)) {
          declaration.name.elements.forEach((element, index) => {
            if (ts.isOmittedExpression(element)) return;
            if (!ts.isIdentifier(element.name) || element.initializer || element.dotDotDotToken)
              throw Error("Expected simple array binding in " + id);
            locals.set(element.name.text, value[index]);
          });
        } else throw Error("Unsupported block view binding: " + id);
      }
    }
    throw Error("Missing block view result: " + id);
  };
}

export function compileStateViews(
  definition: Record<string, unknown> & { id: string },
  callbacks: WeakMap<Function, ts.Node>,
  evaluate: Evaluate,
) {
  const { id, render } = definition;
  const states = definition.states as BlockStates | undefined;
  const upper = (definition.support as {upper?: {when: unknown}} | undefined)?.upper;
  const ticks = definition.tickRanges as {when?: unknown; range: readonly [number, number]}[] | undefined;
  if (ticks) definition.tickRanges = ticks.map(t => ({ ...t, when: t.when ?? {} }));
  const variants = (definition.variants ?? []) as (BlockView & { when: BlockVariant["when"] | Function })[];
  const hasPredicate = typeof upper?.when === "function" || ticks?.some(t => typeof t.when === "function") ||
    variants.some(v => typeof v.when === "function");
  if (!states || !Object.keys(states).length) {
    if (hasPredicate) throw Error("Missing block state: " + id);
    return;
  }
  const node = typeof render === "function" ? callbacks.get(render) : undefined;
  function readsState(child: ts.Node): boolean {
    return (ts.isPropertyAccessExpression(child) && child.name.text === "state") ||
      (ts.isElementAccessExpression(child) && child.argumentExpression.getText() === '"state"') ||
      !!ts.forEachChild(child, readsState);
  }
  const native = node && (!definition.data || readsState(node));
  if (!native && !hasPredicate) return;
  const combinations = stateCombinations({ id, states });
  const result: BlockVariant[] = [];
  // Track all branches before dropping unrelated fields from each selector.
  function enumerate(fn: Function) {
    const run = stateFunction(callbacks.get(fn), evaluate, id);
    const used = new Set<string>();
    const values = combinations.map(state => {
      const input: State = {};
      for (const key of Object.keys(state)) Object.defineProperty(input, key, {
        enumerable: true, get() { used.add(key); return state[key]; },
      });
      return run([{ state: input }]);
    });
    const keys = used.size ? [...used] : Object.keys(combinations[0]);
    const seen = new Map<string, unknown>();
    const selector = (state: State) => Object.fromEntries(keys.map(key => [key, state[key]]));
    combinations.forEach((state, i) => seen.set(JSON.stringify(selector(state)), values[i]));
    const fields = Object.fromEntries(keys.map(key => [key, states![key]]));
    return stateCombinations({ id, states: fields }).map(when => ({ when, value: seen.get(JSON.stringify(when)) }));
  }
  if (native && typeof render === "function") {
    const views = enumerate(render);
    for (const entry of views) {
      const view = entry.value as BlockView;
      if (!view || typeof view !== "object" || Array.isArray(view) || "when" in view)
        throw Error("Expected a block appearance: " + id);
      if (entry === views[0]) definition.texture ??= view.texture;
      if (Object.keys(view).length) result.push({ ...view, when: entry.when });
    }
    delete definition.render;
  }
  function conditions(when: Function) {
    return enumerate(when).flatMap(entry => {
      if (typeof entry.value !== "boolean") throw Error("Expected boolean block predicate: " + id);
      return entry.value ? [entry.when] : [];
    });
  }
  for (const { when, ...view } of variants) {
    const selectors = typeof when === "function" ? conditions(when) : [when];
    for (const selector of selectors) result.push({ ...view, when: selector });
  }
  if (native || definition.variants) definition.variants = result;
  if (ticks) definition.tickRanges = ticks.flatMap(t => typeof t.when === "function"
    ? conditions(t.when).map(when => ({ ...t, when })) : [{ ...t, when: t.when ?? {} }]);
  if (upper && typeof upper.when === "function") {
    const selectors = conditions(upper.when);
    if (selectors.length !== 1) throw Error("Upper support needs one state selector: " + id);
    definition.support = { ...definition.support as object, upper: { ...upper, when: selectors[0] } };
  }
}
