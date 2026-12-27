import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type {
  AnimationPredicate,
  EntityMaterial,
  VisualNumber,
} from "../../../../sdk/entity-visuals.mts";
import { isVisualProperty } from "./expression.mts";
import { parseVisualPredicate } from "./parse.mts";

export function normalizeVisualPredicates(
  entity: EntityPlan,
  resolveConstant?: (name: string) => unknown,
) {
  function compile(predicate: AnimationPredicate | undefined) {
    if (predicate) {
      if (typeof predicate !== "function")
        throw Error("Animation condition must be a TS predicate");
      if ("$actionChannel" in predicate && predicate.$actionChannel !== "main") return;
      if (isVisualProperty(predicate)) return;
      Object.defineProperty(predicate, "$visualExpression", {
        value: parseVisualPredicate(predicate, resolveConstant),
        configurable: true,
      });
    }
  }
  function numeric(value: VisualNumber | undefined) {
    if (typeof value === "function" && !isVisualProperty(value))
      Object.defineProperty(value, "$visualExpression", {
        value: parseVisualPredicate(value, resolveConstant, "number"),
        configurable: true,
      });
  }
  function compileMaterial(material: EntityMaterial | undefined) {
    for (const value of material?.tint ?? []) numeric(value);
    for (const value of [...(material?.uv?.offset ?? []), ...(material?.uv?.scale ?? [])])
      numeric(value);
  }
  for (const value of Object.values(entity.client?.parameters ?? {})) numeric(value);
  for (const clip of Object.values(entity.client?.clips ?? {})) {
    for (const chain of clip.chains ?? []) {
      numeric(chain.forward);
      numeric(chain.down);
      numeric(chain.weight);
    }
    for (const track of clip.tracks) for (const key of track.keys) for (const value of [...key.value,...(key.before??[])]) numeric(value);
  }
  const poses = [
    ...Object.values(entity.stateMachine?.states ?? {}).map((state) => state.animation),
    ...Object.values(entity.parallelActions ?? {}).map(action => action.state.animation),
    ...Object.values(entity.client?.controller?.states ?? {}),
    ...Object.values(entity.client?.controllers ?? {}).flatMap(controller=>Object.values(controller.states)),
  ];
  for (const pose of poses)
    for (const playback of pose?.play ?? [])
      if (typeof playback !== "string") {
        compile(playback.when);
        numeric(playback.weight);
      }
  for (const state of [
    ...Object.values(entity.client?.controller?.states ?? {}),
    ...Object.values(entity.client?.controllers ?? {}).flatMap(controller=>Object.values(controller.states)),
  ])
    for (const transition of state.transitions ?? []) compile(transition.when);
  for (const condition of Object.values(entity.client?.render?.visibility ?? {}))
    compile(condition);
  compileMaterial(entity.client?.render?.material);
  for (const layer of entity.client?.render?.layers ?? []) {
    compile(layer.when);
    compileMaterial(layer.material);
    for (const variant of layer.variants ?? []) compile(variant.when);
  }
}
