import type { AnimationContext } from "./entity-visuals.mts";
import type { Player } from "./runtime.d.mts";

export type VisualProperty<T extends boolean | number = boolean | number> = {
  (state: AnimationContext): T;
  readonly key: string;
  readonly initial: T;
  readonly range?: readonly [number, number];
};

export function visualProperty(key: string, initial: boolean): VisualProperty<boolean>;
export function visualProperty(
  key: string,
  initial: number,
  range?: readonly [number, number],
): VisualProperty<number>;
export function visualProperty(
  key: string,
  initial: boolean | number,
  range?: readonly [number, number],
): VisualProperty {
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) throw Error("Invalid visual property: " + key);
  if (typeof initial === "number") {
    range ??= [0, 1];
    if (range.length !== 2 || !range.every(Number.isFinite) || range[0] >= range[1])
      throw RangeError("Invalid visual range: " + key);
  } else if (typeof initial !== "boolean" || range !== undefined) {
    throw TypeError("Expected a boolean or number: " + key);
  }
  const property = Object.assign(() => initial, {
    key,
    initial,
    range: range && Object.freeze([...range] as const),
  });
  validateValue(property, initial);
  return Object.freeze(property);
}

function validateValue(property: VisualProperty, value: boolean | number) {
  if (typeof value !== typeof property.initial)
    throw TypeError("Invalid visual value: " + property.key);
  if (
    typeof value === "number" &&
    (!Number.isFinite(value) ||
      !property.range ||
      value < property.range[0] ||
      value > property.range[1])
  )
    throw RangeError("Visual value outside range: " + property.key);
}

export interface ViewerVisuals {
  readonly supported: boolean;
  set<T extends boolean | number>(property: VisualProperty<T>, value: NoInfer<T>): void;
  reset(property: VisualProperty): void;
}
export interface EntityVisuals {
  /** Replicate a pose as one batch for all tracking players. */
  apply(values: ReadonlyMap<VisualProperty<number>, number>): void;
  for(viewer: Player): ViewerVisuals;
}

const declarations = new Map<string, readonly VisualProperty[]>();
export function registerVisuals(type: string, properties: readonly VisualProperty[]) {
  declarations.set(type, properties);
}

export function entityVisuals(
  entity: { id: string; typeId: string },
  invoke: (op: string, args: Record<string, unknown>) => unknown,
): EntityVisuals {
  return {
    apply(values) {
      const patch: Record<string,number> = {};
      for(const [property,value] of values) {
        if(!declarations.get(entity.typeId)?.includes(property))throw Error("Undeclared visual property: "+property.key);
        validateValue(property,value);
        patch[property.key]=value;
      }
      if(values.size)invoke("entity.visual.apply",{id:entity.id,patch});
    },
    for(viewer) {
      const args = { id: entity.id, viewer: viewer.id };
      function update(property: VisualProperty, value: number | boolean | null) {
        if (!declarations.get(entity.typeId)?.includes(property))
          throw Error("Undeclared visual property for " + entity.typeId + ": " + property.key);
        if (value !== null) validateValue(property, value);
        invoke("entity.visual.set", { ...args, key: property.key, value });
      }
      return {
        get supported() {
          return invoke("entity.visual.supported", args) === true;
        },
        set(property, value) {
          update(property, value);
        },
        reset(property) {
          update(property, null);
        },
      };
    },
  };
}
