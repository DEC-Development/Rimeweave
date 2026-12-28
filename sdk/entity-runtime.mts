import { Scope } from "./scope.mts";
import { attachModel } from "./entity-model.mts";
import { bindActions, registerStaticActions } from "./entity-action-runtime.mts";
import type { Entity, EntityController } from "./runtime.d.mts";
import { registerVisuals } from "./visual-property.mts";
import type { EntityPlan } from "./entity-plan.mts";
import { animationCueEvent, nativeAnimationCues } from "./entity-timeline.mts";
import { createGoalRuntime,customGoals,type GoalPhase } from "./goal-runtime.mts";

/** Stable, exactly representable Molang integer; declaration order never changes saved state IDs. */
export function nativeStateId(name: string) {
  let hash = 2166136261;
  for (let index = 0; index < name.length; index++)
    hash = Math.imul(hash ^ name.charCodeAt(index), 16777619);
  return (hash >>> 0) >>> 8;
}

type Host = {
  world: {
    getEntities(typeId: string): Entity[];
    __defineEntityStates?(typeId: string, names: string[]): void;
    getEntity?(id:string):Entity|undefined;
    __setGoalActive?(entity:Entity,id:string,active:boolean):void;
    __enableGoalDispatch?(enabled:boolean):void;
  };
  system: {
    runInterval(callback: () => void, ticks: number): number;
    clearRun(handle: number): void;
  };
};
type Instance = { entity: Entity; controller: EntityController; state: string | undefined };
export interface EntityEventSource {
  watch(typeId: string): {
    drain(entities: Entity[]): { entityId: string; eventId: string }[];
    dispose(): void;
  };
}

/** Shared lifecycle semantics; discovery and state changes come from each game's native host. */
export function createEntityBindings({ world, system }: Host, events: EntityEventSource) {
  const goals=createGoalRuntime(world.__setGoalActive);
  const bindings = new Map<
    string,
    {
      factory: (entity: Entity) => EntityController;
      instances: Map<string, Instance>;
      source: ReturnType<EntityEventSource["watch"]>;
    }
  >();
  let timer: number | undefined;
  let tickNumber = 0;
  const disposers = new Set<() => void>();
  function isLoaded(owner: Entity) {
    return !world.getEntity || world.getEntity(owner.id)?.typeId === owner.typeId;
  }
  function tick() {
    tickNumber++;
    for (const [typeId, binding] of [...bindings]) {
      if (bindings.get(typeId) !== binding) continue;
      const seen = new Set<string>();
      const loaded = world.getEntities(typeId);
      for (const entity of loaded) {
        if (bindings.get(typeId) !== binding) break;
        seen.add(entity.id);
        let instance = binding.instances.get(entity.id);
        if (!instance) {
          const controller = binding.factory(entity);
          if (!controller || typeof controller !== "object")
            throw Error("Entity factory must return a controller: " + typeId);
          if (bindings.get(typeId) !== binding) break;
          instance = { entity, controller, state: entity.state };
          binding.instances.set(entity.id, instance);
          try { controller.onAttach?.(); }
          catch (error) {
            if (binding.instances.delete(entity.id)) controller.onDetach?.("dispose");
            throw error;
          }
        }
        if (bindings.get(typeId) !== binding) break;
        const notify = () => {
          const next = instance!.entity.state;
          if (next !== instance!.state) {
            const previous = instance!.state;
            instance!.state = next;
            instance!.controller.onStateChange?.(previous, next);
            // A transition can discard its own actor. Detach it in this pass,
            // before queued events or another tick can read the native handle.
            if (!isLoaded(entity)) {
              seen.delete(entity.id);
              return false;
            }
          }
          return true;
        };
        if (!notify()) continue;
        if (bindings.get(typeId) !== binding) break;
        instance.controller.onTick?.();
        goals.tick(entity);
        if (bindings.get(typeId) === binding) notify();
      }
      if (bindings.get(typeId) !== binding) continue;
      for (const [id, instance] of [...binding.instances])
        if (!seen.has(id)) {
          binding.instances.delete(id);
          instance.controller.onDetach?.("unload");
          goals.detach(id);
        }
      const pending = binding.source.drain(loaded);
      for (const event of pending) {
        if (bindings.get(typeId) !== binding) break;
        binding.instances.get(event.entityId)?.controller.onEvent?.(event.eventId);
      }
    }
  }
  return {
    currentTick: () => tickNumber,
    isLoaded,
    resources(scope: Scope, owner: Entity) {
      return {
        own: (dispose: () => void) => scope.own(dispose),
        interval: (callback: () => void, ticks: number) => scope.interval(system, () => {
          // A timer can remove the owner after discovery but before this interval fires.
          // The next discovery pass still owns onDetach and closes the scope.
          if (!isLoaded(owner)) return;
          callback();
        }, ticks),
      };
    },
    defineStaticActions(typeId: string, definition: EntityPlan) {
      const release = registerStaticActions(typeId, definition);
      const dispose = () => { release(); disposers.delete(dispose); };
      disposers.add(dispose);
    },
    defineGoals(typeId:string,definition:EntityPlan){goals.register(typeId,definition);world.__enableGoalDispatch?.(true);},
    dispatchGoal(id:string,goal:string,phase:GoalPhase){const entity=world.getEntity?.(id);return entity?goals.dispatch(entity,goal,phase):false;},
    defineStates(typeId: string, names: string[]) {
      world.__defineEntityStates?.(typeId, names);
    },
    bind(typeId: string, factory: (entity: Entity) => EntityController, subscribe?: (active: (id: string) => boolean) => () => void) {
      if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(typeId) || typeof factory !== "function")
        throw Error("Expected a namespaced entity type and controller factory");
      if (bindings.has(typeId)) throw Error("Entity type already bound: " + typeId);
      const binding = {
        factory,
        instances: new Map<string, Instance>(),
        source: events.watch(typeId),
      };
      bindings.set(typeId, binding);
      let unsubscribe: (() => void) | undefined;
      try {
        unsubscribe = subscribe?.(id => binding.instances.has(id));
        timer ??= system.runInterval(tick, 1);
      } catch (error) {
        bindings.delete(typeId);
        unsubscribe?.();
        binding.source.dispose();
        throw error;
      }
      const dispose = () => {
        if (bindings.get(typeId) !== binding) return;
        bindings.delete(typeId);
        disposers.delete(dispose);
        if (!bindings.size && timer !== undefined) {
          system.clearRun(timer);
          timer = undefined;
        }
        const instances = [...binding.instances.values()];
        binding.instances.clear();
        const errors: unknown[] = [];
        try {
          unsubscribe?.();
          binding.source.dispose();
        } catch (error) {
          errors.push(error);
        }
        for (const instance of instances)
          try {
            instance.controller.onDetach?.("dispose");
            goals.detach(instance.entity.id);
          } catch (error) {
            errors.push(error);
          }
        if (errors.length) throw errors[0];
      };
      disposers.add(dispose);
      return dispose;
    },
    dispose() {
      const errors: unknown[] = [];
      for (const dispose of [...disposers])
        try {
          dispose();
        } catch (error) {
          errors.push(error);
        }
      goals.dispose();world.__enableGoalDispatch?.(false);
      if (errors.length) throw errors[0];
    },
  };
}

/** Generated entrypoints register the same definition that produced native assets. */
export function bindEntityDefinitions(
  namespace: string,
  definitions: EntityPlan[],
  bindings: ReturnType<typeof createEntityBindings>,
  rig?: import("./entity-model.mts").ModelRig,
  events?: import("./events.mts").GameEventBus,
) {
  for (const definition of definitions) {
    if (definition.client?.properties) registerVisuals(namespace + ":" + definition.id, definition.client.properties);
    bindings.defineStates(
      namespace + ":" + definition.id,
      Object.keys(definition.stateMachine?.states ?? {}),
    );
    const needsCode =
      rig || definition.onMeleeHit || definition.parallelActions || definition.controller ||
      Object.values(definition.events ?? {}).some((event) => event.run) ||
      Object.values(definition.stateMachine?.states ?? {}).some(state =>
        state.run || state.onEnter || state.onExit || state.onTick || nativeAnimationCues(state).length);
    const hasGoals=customGoals(definition).length||Object.keys(definition.stateMachine?.states??{}).some(state=>customGoals(definition,state).length);
    if(hasGoals)bindings.defineGoals(namespace+":"+definition.id,definition);
    if (!needsCode&&!hasGoals) {
      if(definition.stateMachine) bindings.defineStaticActions(namespace+":"+definition.id,definition);
      continue;
    }
    const type = namespace + ":" + definition.id;
    // Defer action changes until the next tick, outside native damage dispatch.
    const pending = new Set<string>();
    const damage = events?.entity.hurt.after;
    const subscribe = definition.onMeleeHit && damage?.supported ? (active: (id: string) => boolean) =>
      damage.subscribe(({source, amount, cause}) => {
        if (source?.typeId === type && active(source.id) && amount > 0 &&
            ["entityAttack", "mob", "mob_attack", "entity_attack"].includes(cause))
          pending.add(source.id);
      }) : undefined;
    bindings.bind(type, (nativeEntity) => {
      const actionBinding = definition.stateMachine ? bindActions(nativeEntity, definition, bindings.currentTick) : undefined;
      const entity = actionBinding?.self ?? nativeEntity;
      const scope = new Scope();
      const pose = rig && attachModel(entity, rig, bindings.currentTick);
      if (pose) scope.own(pose.dispose);
      const controller = definition.controller?.(entity, bindings.resources(scope, entity)) ?? {};
      const states = definition.stateMachine?.states;
      const cueCallbacks = new Map(
        Object.entries(states ?? {}).flatMap(([state, definition]) =>
          nativeAnimationCues(definition).map(
            (cue) =>
              [namespace + ":" + animationCueEvent(state, cue.index), { state, ...cue }] as const,
          ),
        ),
      );
      return {
        onAttach() {
          actionBinding?.attach();
          controller.onAttach?.();
        },
        onTick() {
          if (pending.delete(entity.id)) definition.onMeleeHit?.(entity);
          if (entity.state) states?.[entity.state]?.onTick?.(entity);
          controller.onTick?.();
          actionBinding?.tick();
        },
        onStateChange(previous, current) {
          pose?.change(current);
          entity.cancelAction?.("main");
          if (previous) states?.[previous]?.onExit?.(entity);
          if (current) {
            const state = states?.[current];
            if (state?.onEnter) {
              state.onEnter(entity);
              if (!bindings.isLoaded(entity)) return;
            }
            if (state?.run && entity.state === current) entity.run(state.run, { channel: "main", interrupt: true });
          }
          controller.onStateChange?.(previous, current);
        },
        onEvent(eventId) {
          const cue = cueCallbacks.get(eventId);
          if (cue) {
            const run = () => cue.run(entity, { state: cue.state, tick: cue.tick });
            if (pose) pose.cue(cue.state, cue.tick, run);
            else run();
            return;
          }
          const prefix = namespace + ":";
          if (eventId.startsWith(prefix))
            definition.events?.[eventId.slice(prefix.length)]?.run?.(entity);
          controller.onEvent?.(eventId);
        },
        onDetach(reason) {
          pending.delete(entity.id);
          try { controller.onDetach?.(reason); }
          finally {
            try { actionBinding?.dispose(reason === "dispose", bindings.isLoaded); }
            finally { scope.close(); }
          }
        },
      };
    }, subscribe);
  }
}
