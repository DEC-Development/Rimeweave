import * as gen from "../../../sdk/worldgen.mts";
import { surface } from "../../../sdk/surface.mts";
import { creative } from "../../../sdk/creative.mts";
import ts from "typescript";
import { components, compileHudRender } from "../ui/render.mts";
import * as ui from "../../../sdk/ui/index.mts";
import { motion } from "../../../sdk/motion.mts";
import { ai } from "../../../sdk/entity-ai.mts";
import type { Config } from "../../project/types.mts";
import { worldModule, type ModuleSymbols } from "./symbols.mts";
import type { Registry } from "./registry.mts";
import type { Evaluator } from "./evaluate.mts";
import { register } from "./register.mts";
const factories = {
  landmarkRef: gen.landmarkRef,
  compound: gen.compound,
  stamp: gen.stamp,
  grove: gen.grove,
  scatter: gen.scatter,
  ore: gen.ore,
  terrain: gen.terrain,
  biome: gen.biome,
  landmark: gen.landmark,
  template: gen.template,
  box: gen.box,
  portal: gen.portal,
};

const uiFactories = {
  ...components,
  Slot: ui.Slot,
  SlotGrid: ui.SlotGrid,
  defineContainerScreen: ui.defineContainerScreen,
};

/** Resolve only known SDK factories and declaration functions. */
export function resolveCall(
  node: ts.CallExpression,
  c: Config,
  symbols: ModuleSymbols,
  registry: Registry,
  evaluator: Evaluator,
): unknown {
  const {
    worldImports,
    namespaces,
    creativeMethod,
    uiImports,
    uiNamespaces,
    isSurface,
    isMotion,
    isAI,
    registration,
    source,
    variables,
  } = symbols;
  const { references, arrangements } = registry;
  const { array, callback, unsupported } = evaluator;
  const compileRender = (render: Function) =>
    compileHudRender(render, source, variables, uiImports, uiNamespaces);

  const callee = node.expression;
  const worldName = ts.isIdentifier(callee)
    ? worldImports.get(callee.text)
    : ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        namespaces.get(callee.expression.text) === worldModule
      ? callee.name.text
      : undefined;
  if (worldName && Object.hasOwn(factories, worldName)) {
    const factory = factories[worldName as keyof typeof factories] as (
      ...args: unknown[]
    ) => unknown;
    const args = array(node.arguments);
    if (
      (worldName === "box" || worldName === "ore" || worldName === "scatter") &&
      typeof args[0] === "object" &&
      args[0]
    ) {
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
  const uiName = ts.isIdentifier(callee)
    ? uiImports.get(callee.text)
    : ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        uiNamespaces.has(callee.expression.text)
      ? callee.name.text
      : undefined;
  if (
    ts.isPropertyAccessExpression(callee) &&
    isSurface(callee.expression) &&
    Object.hasOwn(surface, callee.name.text)
  ) {
    const factory = surface[callee.name.text as keyof typeof surface] as (
      ...args: unknown[]
    ) => unknown;
    return factory(...array(node.arguments));
  }
  if (
    ts.isPropertyAccessExpression(callee) &&
    isMotion(callee.expression) &&
    Object.hasOwn(motion, callee.name.text)
  ) {
    const factory = motion[callee.name.text as keyof typeof motion] as (
      ...args: unknown[]
    ) => unknown;
    return factory(...array(node.arguments));
  }
  // A component passed directly as render must be created inside the UI evaluator.
  // Serializing the SDK wrapper would lose the user's function and its imports.
  if (uiName === "component") return callback(node);
  if (uiName && Object.hasOwn(uiFactories, uiName)) {
    const factory = uiFactories[uiName as keyof typeof uiFactories] as (
      ...args: unknown[]
    ) => unknown;
    const args = array(node.arguments);
    if (uiName === "DragPath") {
      const path = args[0] as ui.DragPathOptions;
      if (typeof path.dot === "function")
        args[0] = {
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
  if (
    ts.isPropertyAccessExpression(callee) &&
    isAI(callee.expression) &&
    Object.hasOwn(ai, callee.name.text)
  ) {
    const factory = ai[callee.name.text as keyof typeof ai] as (...args: unknown[]) => unknown;
    return factory(...array(node.arguments));
  }

  const declaration = registration(callee);
  if (!declaration) return unsupported(node);
  return register(declaration, node, array(node.arguments), c, symbols, registry, evaluator);
}
