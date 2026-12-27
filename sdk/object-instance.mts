import type { DataStore } from "./game.mts";

type Scalar = string | number | boolean;
export type StateSchema = Readonly<Record<string, readonly Scalar[]>>;
export type StateValues<S extends StateSchema> = {
  -readonly [K in keyof S]: S[K][number] extends number ? number : S[K][number];
};
export type ComputedValues<C> = {
  readonly [K in keyof C]: C[K] extends (...args: never[]) => infer V ? V : never;
};
export interface InstanceFields<S extends StateSchema, C> {
  readonly definition: { readonly id: string; readonly name?: string };
  readonly state: StateValues<S>;
  readonly computed: ComputedValues<C>;
}

const prefix = "rw_state_";
export function validateStoredState(schema: StateSchema, id: string, data?: object) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema))
    throw Error("Invalid state schema: " + id);
  for (const [key, values] of Object.entries(schema)) {
    if (
      !/^[a-zA-Z_][a-zA-Z0-9_]{0,90}$/.test(key) ||
      !Array.isArray(values) ||
      !values.length ||
      new Set(values).size !== values.length ||
      values.some(
        (v) =>
          typeof v !== typeof values[0] ||
          !(typeof v === "string" || typeof v === "boolean" || Number.isFinite(v)),
      )
    )
      throw Error(`Invalid state: ${id}.${key}`);
    if (data && Object.hasOwn(data, prefix + key))
      throw Error("Reserved state field: " + prefix + key);
  }
}

/** Item and entity storage belongs to the host. Never store instance values on the definition. */
export function storedState(schema: StateSchema, store: () => DataStore): object {
  const state = Object.create(null);
  for (const [key, values] of Object.entries(schema)) {
    const field = prefix + key;
    Object.defineProperty(state, key, {
      enumerable: true,
      get() {
        const value = store().get<Scalar>(field) ?? values[0];
        if (!values.includes(value)) throw RangeError("Invalid stored state: " + key);
        return value;
      },
      set(value: Scalar) {
        if (!values.includes(value)) throw RangeError("Invalid state: " + key);
        store().set(field, value);
      },
    });
  }
  return Object.preventExtensions(state);
}

/** Read through to current host values on every access, including after a suspended action. */
export function bindInstance(self: object, definition: object, state?: object): void {
  const computed = Object.create(null);
  const functions = (definition as { computed?: Record<string, (self: object) => unknown> })
    .computed;
  for (const [name, derive] of Object.entries(functions ?? {})) {
    Object.defineProperty(computed, name, { enumerable: true, get: () => derive(self) });
  }
  Object.defineProperties(self, {
    definition: { value: definition, configurable: true },
    ...(state === undefined ? {} : { state: { value: state } }),
    computed: { value: Object.preventExtensions(computed), configurable: true },
  });
}
