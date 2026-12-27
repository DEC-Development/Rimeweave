import { applyTraits } from "./object-traits.mts";
import { validateStoredState } from "./object-instance.mts";
export {
  bindInstance,
  storedState,
  type StateSchema,
  type StateValues,
  type ComputedValues,
  type InstanceFields,
} from "./object-instance.mts";
import type { Resource } from "./resource.mts";
import type { WikiNotes } from "./wiki.mts";

export type ObjectKind = "item" | "block" | "entity";
export type ObjectId<K extends ObjectKind, Id extends string> =
  Id | (Resource<K> & { readonly id: Id });

/** Shared identity of a registered definition. Instances keep their own state. */
export interface GameObject<K extends ObjectKind, Id extends string = string> extends Resource<K> {
  readonly id: Id;
  readonly name?: string;
  readonly wiki?: WikiNotes;
}

type Options<T> = Omit<T, "id" | "displayName"> & { readonly name?: string };
export type ObjectOptions<T> = Options<T> & { readonly base?: Partial<Options<T>> };

/** A required field can come from either the definition or its template. */
export type RequiredOption<T, K extends keyof T> = Pick<T, K> | { readonly base: Pick<T, K> };

/** The SDK, static collector and game bindings all use this merge order. */
export function objectDefinition(
  kind: ObjectKind,
  key: string | { readonly id: string },
  options: object,
) {
  const id = typeof key === "string" ? key : key?.id;
  if (
    typeof id !== "string" ||
    !id ||
    !options ||
    typeof options !== "object" ||
    Array.isArray(options)
  )
    throw Error(`Expected ${kind}(id, options)`);
  const { base, ...own } = options as Record<string, unknown>;
  if (base !== undefined && (!base || typeof base !== "object" || Array.isArray(base)))
    throw Error(`Invalid ${kind} template: ${id}`);
  const result: Record<string, unknown> & { id: string } = { ...base, ...own, id };
  applyTraits(
    kind === "entity",
    result,
    (base as Record<string, unknown> | undefined)?.traits,
    own.traits,
  );
  if (
    result.computed !== undefined &&
    (!result.computed ||
      typeof result.computed !== "object" ||
      Array.isArray(result.computed) ||
      Object.values(result.computed).some((fn) => typeof fn !== "function"))
  )
    throw Error("Expected computed functions: " + id);
  if (kind !== "block" && result.state !== undefined) {
    validateStoredState(
      result.state as import("./object-instance.mts").StateSchema,
      id,
      result.data as object | undefined,
    );
    if (kind === "item" && Object.keys(result.state as object).length) {
      if (result.maxStackSize !== undefined && result.maxStackSize !== 1)
        throw Error("Item state requires maxStackSize 1: " + id);
      result.maxStackSize = 1;
    }
  }
  if (result.name !== undefined) {
    if (typeof result.name !== "string" || !result.name.trim()) throw Error("Invalid name: " + id);
    result.displayName = result.name;
  }
  if (kind === "block" && result.state !== undefined) {
    result.states = result.state;
    delete result.state;
  }
  return result;
}
