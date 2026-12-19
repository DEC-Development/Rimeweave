import type { EntityPlan } from "./entity-plan.mts";
import type { EntityBehavior, ScriptGoalController } from "./entity-ai.mts";
import type { Entity } from "./runtime.d.mts";

type CustomGoal = Extract<EntityBehavior, { kind: "custom" }>;
export type GoalPhase = "canStart" | "canContinue" | "start" | "tick" | "stop";
type Instance = { goal: CustomGoal; controller: ScriptGoalController; running: boolean };

export function customGoals(definition: EntityPlan, state?: string): CustomGoal[] {
  return (
    definition.stateMachine?.states[state ?? definition.stateMachine.initial]?.behaviors ??
    definition.behaviors ??
    []
  ).filter((goal): goal is CustomGoal => goal.kind === "custom");
}

export function createGoalRuntime(
  setActive?: (entity: Entity, id: string, active: boolean) => void,
) {
  const definitions = new Map<string, EntityPlan>();
  const entities = new Map<
    string,
    { state: string | undefined; entity: Entity; goals: Map<string, Instance> }
  >();
  function invoke(callback: (() => unknown) | undefined) {
    const value = callback?.();
    if (value && typeof (value as PromiseLike<unknown>).then === "function")
      throw Error("Script goals are synchronous");
    return value;
  }
  function stop(entity: Entity, instance: Instance, loaded = true) {
    if (!instance.running) return;
    instance.running = false;
    if (loaded) setActive?.(entity, instance.goal.id, false);
    invoke(instance.controller.onStop?.bind(instance.controller));
  }
  function clear(id: string, loaded = true) {
    const entry = entities.get(id);
    if (!entry) return;
    entities.delete(id);
    for (const goal of entry.goals.values()) stop(entry.entity, goal, loaded);
  }
  function sync(entity: Entity) {
    const definition = definitions.get(entity.typeId);
    if (!definition) return;
    const state = entity.state,
      entry = entities.get(entity.id);
    if (entry && entry.state === state) return entry;
    clear(entity.id);
    const goals = new Map<string, Instance>();
    for (const goal of customGoals(definition, state)) {
      setActive?.(entity, goal.id, false);
      const controller = goal.create(entity);
      if (!controller || typeof controller.canStart !== "function")
        throw Error("Custom goal must supply canStart: " + goal.id);
      goals.set(goal.id, { goal, controller, running: false });
    }
    const next = { state, entity, goals };
    entities.set(entity.id, next);
    return next;
  }
  function eligible(instance: Instance, continuing: boolean) {
    const callback = continuing
      ? (instance.controller.canContinue ?? instance.controller.canStart)
      : instance.controller.canStart;
    return invoke(callback.bind(instance.controller)) === true;
  }
  function start(entity: Entity, instance: Instance) {
    if (instance.running) return;
    instance.running = true;
    setActive?.(entity, instance.goal.id, true);
    invoke(instance.controller.onStart?.bind(instance.controller));
  }
  return {
    register(typeId: string, definition: EntityPlan) {
      definitions.set(typeId, definition);
    },
    /** Java delegates eligibility and lifecycle to the actual GoalSelector. */
    dispatch(entity: Entity, id: string, phase: GoalPhase): boolean {
      const instance = sync(entity)?.goals.get(id);
      if (!instance) return false;
      switch (phase) {
        case "canStart":
          return eligible(instance, false);
        case "canContinue":
          return instance.running && eligible(instance, true);
        case "start":
          start(entity, instance);
          break;
        case "tick":
          if (instance.running) invoke(instance.controller.onTick?.bind(instance.controller));
          break;
        case "stop":
          stop(entity, instance);
          break;
      }
      return false;
    },
    /** Bedrock uses a shared priority scheduler and native component gates. */
    tick(entity: Entity) {
      if (!setActive) return;
      const entry = sync(entity);
      if (!entry) return;
      const selected = new Set<Instance>(),
        controls = new Set<string>();
      for (const instance of [...entry.goals.values()].sort(
        (a, b) => a.goal.priority - b.goal.priority,
      )) {
        if (
          instance.goal.controls.some((control) => controls.has(control)) ||
          !eligible(instance, instance.running)
        )
          continue;
        selected.add(instance);
        for (const control of instance.goal.controls) controls.add(control);
      }
      for (const instance of entry.goals.values())
        if (!selected.has(instance)) stop(entity, instance);
      for (const instance of selected) {
        start(entity, instance);
        invoke(instance.controller.onTick?.bind(instance.controller));
      }
    },
    detach(id: string) {
      clear(id, false);
    },
    dispose() {
      for (const id of [...entities.keys()]) clear(id);
      definitions.clear();
    },
  };
}
