import type { ActionControl } from "./entity-actions.mts";
import type { EntityPlan, ParallelActionPlan } from "./entity-plan.mts";
import type { Entity } from "./runtime.d.mts";

const controls = new Map<string, ActionControl>();
const staticTypes = new Map<string, EntityPlan>();
const staticHandles = new WeakMap<Entity, { definition: EntityPlan; actions: ActionControl }>();

/** Native-only actions need neither a script event subscription nor per-tick entity queries. */
export function registerStaticActions(typeId: string, definition: EntityPlan) {
  staticTypes.set(typeId, definition);
  return () => {
    if (staticTypes.get(typeId) === definition) staticTypes.delete(typeId);
  };
}

export function actionControl(id: string, entity?: Entity): ActionControl | undefined {
  const attached = controls.get(id);
  if (attached || !entity) return attached;
  const definition = staticTypes.get(entity.typeId);
  if (!definition) return undefined;
  const existing = staticHandles.get(entity);
  if (existing?.definition === definition) return existing.actions;
  const binding = bindActions(
    entity,
    definition,
    () => 0,
    () => staticTypes.get(entity.typeId) === definition,
  );
  const actions = binding.self.actions!;
  staticHandles.set(entity, { definition, actions });
  return actions;
}

export const actionStartEvent = (name: string) => "rw_action_start_" + name;
export const actionStopEvent = (channel: string) => "rw_action_stop_" + channel;
export const actionProperty = (channel: string) => "rw_action_" + channel;

type Running = { name: string; plan: ParallelActionPlan; tick: number; started: number };

export function bindActions(
  entity: Entity,
  definition: EntityPlan,
  now: () => number,
  enabled = () => true,
) {
  const parallel = definition.parallelActions ?? {};
  const running = new Map<string, Running>();
  const channels = [...new Set(Object.values(parallel).map((plan) => plan.channel))];
  const main = definition.stateMachine?.states ?? {};
  let disposed = false;
  let stoppingAll = false;
  function lane(name: string) {
    if (Object.hasOwn(main, name)) return "main";
    if (Object.hasOwn(parallel, name)) return parallel[name].channel;
    throw Error("Unknown entity action: " + name);
  }
  function stop(channel = "main") {
    if (disposed || !enabled()) return false;
    if (channel === "main") {
      if (!entity.state || entity.state === "idle") return false;
      entity.setState("idle");
      return true;
    }
    const previous = running.get(channel);
    if (!previous) return false;
    entity.triggerEvent(actionStopEvent(channel));
    running.delete(channel);
    self.cancelAction?.(channel);
    previous.plan.state.onExit?.(self);
    return true;
  }
  const api: ActionControl = {
    current(channel = "main") {
      return channel === "main" ? entity.state : running.get(channel)?.name;
    },
    isRunning(name) {
      return api.current(lane(name)) === name;
    },
    start(name, { interrupt = false } = {}) {
      if (disposed || stoppingAll || !enabled()) return false;
      const channel = lane(name);
      const previous = api.current(channel);
      if (previous === name) return false;
      if (previous && previous !== "idle" && !interrupt) return false;
      if (channel === "main") {
        entity.setState(name);
        return true;
      }
      if (previous) stop(channel);
      if (running.has(channel)) return false; // an exit handler may start another action
      const active = { name, plan: parallel[name], tick: 0, started: now() };
      entity.triggerEvent(actionStartEvent(name));
      running.set(channel, active);
      try {
        active.plan.state.onEnter?.(self);
        if (running.get(channel) === active && active.plan.state.run)
          self.run(active.plan.state.run, { channel, interrupt: true });
        fire(active);
      } catch (error) {
        if (running.get(channel) === active) stop(channel);
        throw error;
      }
      return true;
    },
    stop,
    stopAll() {
      stoppingAll = true;
      try {
        stop();
        for (const channel of [...running.keys()]) stop(channel);
      } finally {
        stoppingAll = false;
      }
    },
  };
  const self = Object.create(entity, { actions: { value: api, enumerable: true } }) as Entity;
  function fire(active: Running) {
    for (const cue of active.plan.state.timeline ?? []) {
      if (running.get(active.plan.channel) !== active) return;
      if (cue.tick === active.tick) cue.run?.(self, { state: active.name, tick: active.tick });
    }
  }

  return {
    self,
    attach() {
      controls.set(entity.id, api);
      // Parallel actions are scoped to the loaded instance.
      for (const channel of channels) entity.triggerEvent(actionStopEvent(channel));
    },
    tick() {
      for (const [channel, active] of [...running]) {
        if (running.get(channel) !== active) continue;
        const elapsed = now() - active.started;
        if (elapsed <= active.tick) continue;
        active.tick = elapsed;
        if (active.plan.duration !== undefined && active.tick >= active.plan.duration) {
          stop(channel);
          if (active.plan.next && !running.has(channel)) api.start(active.plan.next);
          continue;
        }
        fire(active);
        if (running.get(channel) === active) active.plan.state.onTick?.(self);
      }
    },
    dispose(resetVisuals = false, isLoaded?: (owner: Entity) => boolean) {
      disposed = true;
      self.cancelAction?.("main");
      for (const channel of running.keys()) self.cancelAction?.(channel);
      if (controls.get(entity.id) === api) controls.delete(entity.id);
      try {
        // A disposed runtime may be replaced while the entity is still in the world.
        if (!resetVisuals || !running.size) return;
        if (isLoaded && !isLoaded(entity)) return;
        if (entity.isAlive)
          for (const channel of running.keys()) entity.triggerEvent(actionStopEvent(channel));
      } finally {
        running.clear();
      }
    },
  };
}
