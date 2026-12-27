import { bindInstance, storedState, type InstanceFields, type StateSchema } from "./object.mts";
import type { Entity } from "./runtime.d.mts";

export type EntityInstance<T, S extends StateSchema | undefined, C> = S extends StateSchema
  ? Omit<T, "state"> & InstanceFields<S, C>
  : T & Omit<InstanceFields<{}, C>, "state">;

export type EntityComputed<T, S extends StateSchema | undefined> =
  Record<string, (self: EntityInstance<T, S, {}>) => unknown>;

/** Native actions and goals always read the original handle's string state. */
export function entityInstance(definition: {
  readonly id: string;
  readonly state?: StateSchema;
  readonly computed?: Record<string, (self: Entity) => unknown>;
}) {
  const schema = definition.state;
  const instances = new WeakMap<Entity, Entity>();
  return function instance<T extends Entity>(self: T): T {
    const existing = instances.get(self);
    if (existing) return existing as T;
    const view = schema === undefined ? self : Object.create(self);
    bindInstance(view, definition, schema && storedState(schema, () => self.data));
    instances.set(self, view);
    return view;
  };
}
