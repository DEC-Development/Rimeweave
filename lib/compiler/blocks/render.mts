import type { BlockPlan } from "../../../sdk/content-plan.mts";
import ts from "typescript";
import type { BlockView } from "../../../sdk/block.mts";

/** Collect the finite native appearances without running a project's decision code. */
export function blockViews(node: ts.Node | undefined, evaluate: (expr: ts.Expression) => unknown) {
  if (
    !node ||
    !(
      ts.isMethodDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node)
    ) ||
    !node.body
  )
    throw Error("Expected a static block render function");
  const views: BlockView[] = [];
  function add(expr: ts.Expression) {
    if (ts.isParenthesizedExpression(expr)) return add(expr.expression);
    if (ts.isConditionalExpression(expr)) {
      add(expr.whenTrue);
      add(expr.whenFalse);
      return;
    }
    const view = evaluate(expr) as BlockView;
    if (
      !view ||
      typeof view !== "object" ||
      Array.isArray(view) ||
      Object.keys(view).some(
        (key) => !["model", "light", "collision", "selection", "redstone", "texture"].includes(key),
      )
    )
      throw Error("render must return a static block appearance");
    if (!views.some((value) => JSON.stringify(value) === JSON.stringify(view))) views.push(view);
  }
  function visit(child: ts.Node) {
    if (ts.isFunctionLike(child)) return;
    if (ts.isReturnStatement(child)) {
      if (!child.expression) throw Error("Missing render result");
      add(child.expression);
    } else ts.forEachChild(child, visit);
  }
  if (ts.isBlock(node.body)) visit(node.body);
  else add(node.body);
  if (!views.length) throw Error("render must return a block appearance");
  return views;
}

export function applyViews(block: BlockPlan, views: BlockView[]) {
  if (views.length === 1) return Object.assign(block, views[0]);
  const names = views.map((_, i) => "v" + i);
  return Object.assign(block, {
    states: { ...block.states, rw_view: names },
    variants: [
      ...(block.variants ?? []),
      ...views.flatMap((view, i) =>
        Object.keys(view).length ? [{ ...view, when: { rw_view: names[i] } }] : [],
      ),
    ],
  });
}
