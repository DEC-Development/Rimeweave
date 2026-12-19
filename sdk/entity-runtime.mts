import type { Entity, EntityController } from "./runtime.d.mts";
import type { EntityDefinition } from "./entity.mts";
import { animationCueEvent, nativeAnimationCues } from "./entity-timeline.mts";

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
  const bindings = new Map<
    string,
    {
      factory: (entity: Entity) => EntityController;
      instances: Map<string, Instance>;
      source: ReturnType<EntityEventSource["watch"]>;
    }
  >();
  let timer: number | undefined;
  const disposers = new Set<() => void>();
  function tick() {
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
          controller.onAttach?.();
        }
        if (bindings.get(typeId) !== binding) break;
        const notify = () => {
          const next = instance!.entity.state;
          if (next !== instance!.state) {
            const previous = instance!.state;
            instance!.state = next;
            instance!.controller.onStateChange?.(previous, next);
          }
        };
        notify();
        if (bindings.get(typeId) !== binding) break;
        instance.controller.onTick?.();
        if (bindings.get(typeId) === binding) notify();
      }
      if (bindings.get(typeId) !== binding) continue;
      for (const [id, instance] of [...binding.instances])
        if (!seen.has(id)) {
          binding.instances.delete(id);
          instance.controller.onDetach?.();
        }
      const pending = binding.source.drain(loaded);
      for (const event of pending) {
        if (bindings.get(typeId) !== binding) break;
        binding.instances.get(event.entityId)?.controller.onEvent?.(event.eventId);
      }
    }
  }
  return {
    defineStates(typeId: string, names: string[]) {
      world.__defineEntityStates?.(typeId, names);
    },
    bind(typeId: string, factory: (entity: Entity) => EntityController) {
      if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(typeId) || typeof factory !== "function")
        throw Error("Expected a namespaced entity type and controller factory");
      if (bindings.has(typeId)) throw Error("Entity type already bound: " + typeId);
      const binding = {
        factory,
        instances: new Map<string, Instance>(),
        source: events.watch(typeId),
      };
      bindings.set(typeId, binding);
      try {
        timer ??= system.runInterval(tick, 1);
      } catch (error) {
        bindings.delete(typeId);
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
          binding.source.dispose();
        } catch (error) {
          errors.push(error);
        }
        for (const instance of instances)
          try {
            instance.controller.onDetach?.();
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
      if (errors.length) throw errors[0];
    },
  };
}

/** Generated entrypoints register the same definition that produced native assets. */
export function bindEntityDefinitions(
  namespace: string,
  definitions: EntityDefinition[],
  bindings: ReturnType<typeof createEntityBindings>,
) {
  for (const definition of definitions) {
    bindings.defineStates(
      namespace + ":" + definition.id,
      Object.keys(definition.stateMachine?.states ?? {}),
    );
    const needsCode =
      definition.controller ||
      Object.values(definition.events ?? {}).some((event) => event.run) ||
      Object.values(definition.stateMachine?.states ?? {}).some(
        (state) =>
          state.onEnter || state.onExit || state.onTick || nativeAnimationCues(state).length,
      );
    if (!needsCode) continue;
    bindings.bind(namespace + ":" + definition.id, (entity) => {
      const controller = definition.controller?.(entity) ?? {};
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
          controller.onAttach?.();
        },
        onTick() {
          if (entity.state) states?.[entity.state]?.onTick?.(entity);
          controller.onTick?.();
        },
        onStateChange(previous, current) {
          if (previous) states?.[previous]?.onExit?.(entity);
          if (current) states?.[current]?.onEnter?.(entity);
          controller.onStateChange?.(previous, current);
        },
        onEvent(eventId) {
          const cue = cueCallbacks.get(eventId);
          if (cue) {
            cue.run(entity, { state: cue.state, tick: cue.tick });
            return;
          }
          const prefix = namespace + ":";
          if (eventId.startsWith(prefix))
            definition.events?.[eventId.slice(prefix.length)]?.run?.(entity);
          controller.onEvent?.(eventId);
        },
        onDetach() {
          controller.onDetach?.();
        },
      };
    });
  }
}
