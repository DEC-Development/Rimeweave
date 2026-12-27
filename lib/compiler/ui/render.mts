import ts from "typescript";
import { runInNewContext } from "node:vm";
import * as ui from "../../../sdk/ui/index.mts";
import type { HudNode, HudState, HudPointerEvent } from "../../../sdk/ui/index.mts";

export const components = Object.freeze({
  animate: ui.animate,
  Pressable: ui.Pressable,
  DragPath: ui.DragPath,
  component: ui.component,
  Clip: ui.Clip,
  Opacity: ui.Opacity,
  key: ui.key,
  remember: ui.remember,
  animateAsState: ui.animateAsState,
  rememberAnimation: ui.rememberAnimation,
  onChange: ui.onChange,
  tween: ui.tween,
  Animated: ui.Animated,
  Animate: ui.Animate,
  Fade: ui.Fade,
  FadeIn: ui.FadeIn,
  FadeOut: ui.FadeOut,
  Slide: ui.Slide,
  SlideIn: ui.SlideIn,
  SlideOut: ui.SlideOut,
  EaseIn: ui.EaseIn,
  EaseOut: ui.EaseOut,
  EaseInOut: ui.EaseInOut,
  Loop: ui.Loop,
  At: ui.At,
  Crosshair: ui.Crosshair,
  PatternGrid: ui.PatternGrid,
  drawPattern: ui.drawPattern,
  tracePoints: ui.tracePoints,
  Preview: ui.Preview,
  Column: ui.Column,
  Row: ui.Row,
  Stack: ui.Stack,
  Text: ui.Text,
  Progress: ui.Progress,
  Rect: ui.Rect,
  Image: ui.Image,
  Visible: ui.Visible,
  When: ui.When,
  List: ui.List,
});

/** Evaluate only the UI callback and its referenced module declarations.
 * Gameplay entrypoints and runtime imports are not executed during preview/build. */
export const compileHudRender = compileUiCallback<HudNode>;
export const compileHudPointer = compileUiCallback<HudState>;

function compileUiCallback<T>(
  render: Function,
  source: ts.SourceFile,
  variables: ReadonlyMap<string, ts.Expression | ts.FunctionDeclaration>,
  imports: ReadonlyMap<string, string>,
  namespaces: ReadonlySet<string>,
): (state: Readonly<HudState>, event?: HudPointerEvent) => T {
  const code = render.toString();
  const parsed = ts.createSourceFile(
    "ui-render.js",
    "(" + code + ")",
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const referenced = new Set<string>(),
    declarations: string[] = [];
  function dependencies(node: ts.Node) {
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      if (
        parent &&
        ((ts.isPropertyAccessExpression(parent) && parent.name === node) ||
          (ts.isPropertyAssignment(parent) && parent.name === node) ||
          (ts.isBindingElement(parent) && (parent.name === node || parent.propertyName === node)))
      )
        return;
      declare(node.text);
    }
    ts.forEachChild(node, dependencies);
  }
  function declare(name: string) {
    if (referenced.has(name)) return;
    const initializer = variables.get(name);
    if (!initializer) return;
    referenced.add(name);
    dependencies(initializer);
    declarations.push(
      ts.isFunctionDeclaration(initializer)
        ? initializer.getText(source)
        : "const " + name + " = " + initializer.getText(source) + ";",
    );
  }
  dependencies(parsed);
  const scope: Record<string, unknown> = {};
  for (const [local, exported] of imports)
    if (Object.hasOwn(components, exported))
      scope[local] = components[exported as keyof typeof components];
  for (const namespace of namespaces) scope[namespace] = components;
  const body = declarations.join("\n") + "\n(" + code + ")(__rw_preview_state, __rw_event)";
  return (state, event) => {
    try {
      const result = runInNewContext(
        body,
        {
          ...scope,
          __rw_event: event && { ...event },
          __rw_preview_state: JSON.parse(JSON.stringify(state)),
        },
        { timeout: 300, contextCodeGeneration: { strings: false, wasm: false } },
      );
      return JSON.parse(JSON.stringify(result)) as T;
    } catch (error) {
      throw Error("Unable to evaluate HUD callback: " + String(error));
    }
  };
}
