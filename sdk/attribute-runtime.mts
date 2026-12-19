import { nativeAttributes } from "./attributes.mts";
import type {
  AttributeAPI,
  AttributeDefinition,
  AttributeRef,
  AttributeSnapshot,
  AttributeModifier,
  AttributeBonus,
  AttributeChangeEvent,
} from "./attributes.mts";
import type { Entity } from "./runtime.d.mts";
import type { DataValue } from "./game.mts";
import type { EventListener } from "./events.mts";
export type StatusInvoke = (operation: string, args: Record<string, unknown>) => unknown;
export type StatusPlatform = "java" | "bedrock";
interface Ledger {
  base: number;
  modifiers: AttributeModifier[];
}
export function assertSync(result: unknown) {
  if (result && typeof (result as PromiseLike<unknown>).then === "function")
    throw Error("Status callbacks must be synchronous");
}
export function calculateAttribute(base: number, modifiers: readonly AttributeModifier[]) {
  const flat =
    base + modifiers.filter((m) => m.operation === "add").reduce((sum, m) => sum + m.amount, 0);
  let total =
    flat +
    flat *
      modifiers.filter((m) => m.operation === "multiplyBase").reduce((sum, m) => sum + m.amount, 0);
  for (const m of modifiers) if (m.operation === "multiplyTotal") total *= 1 + m.amount;
  if (!Number.isFinite(total)) throw Error("Attribute calculation overflow");
  return total;
}
export function createAttributes(
  namespace: string,
  platform: StatusPlatform,
  invoke: StatusInvoke,
) {
  const definitions = new Map<string, AttributeDefinition>(),
    listeners = new Set<EventListener<AttributeChangeEvent>>();
  function definition(ref: AttributeDefinition) {
    const value = definitions.get(ref.id);
    if (!value) throw Error("Unregistered attribute: " + ref.id);
    return value;
  }
  const key = (ref: AttributeRef) =>
    "rw.attribute." + (typeof ref === "string" ? "native." + ref : "custom." + definition(ref).id);
  function ledger(entity: Entity, ref: AttributeRef): Ledger | undefined {
    return entity.data.get(key(ref)) as unknown as Ledger | undefined;
  }
  function native(entity: Entity, ref: string) {
    if (!Object.hasOwn(nativeAttributes, ref)) throw Error("Unknown native attribute: " + ref);
    return invoke("attribute.get", { id: entity.id, attribute: ref }) as AttributeSnapshot | null;
  }
  function get(entity: Entity, ref: AttributeRef): AttributeSnapshot | undefined {
    if (typeof ref === "string") {
      const current = native(entity, ref);
      if (!current) return undefined;
      const state = platform === "bedrock" && current.writable ? ledger(entity, ref) : undefined;
      return { ...current, base: state?.base ?? current.base };
    }
    const d = definition(ref),
      state = ledger(entity, d),
      base = state?.base ?? d.defaultValue;
    return {
      base,
      value: Math.max(
        d.min ?? -Infinity,
        Math.min(d.max ?? Infinity, calculateAttribute(base, state?.modifiers ?? [])),
      ),
      writable: true,
    };
  }
  function changed(entity: Entity, ref: AttributeRef, previous: AttributeSnapshot) {
    const current = get(entity, ref);
    if (current && (current.value !== previous.value || current.base !== previous.base))
      for (const fn of [...listeners])
        if (listeners.has(fn)) assertSync(fn({ entity, attribute: ref, previous, current }));
  }
  function write(entity: Entity, ref: AttributeRef, state: Ledger) {
    if (typeof ref === "string") {
      // Stable Bedrock can set the native movement attribute's current value, not its maximum.
      const value = calculateAttribute(state.base, state.modifiers);
      if (!invoke("attribute.write", { id: entity.id, attribute: ref, value }))
        throw Error("Native attribute write rejected: " + ref);
    }
    entity.data.set(key(ref), state as unknown as DataValue);
  }
  function modify(
    entity: Entity,
    ref: AttributeRef,
    operation: "base" | "set" | "remove",
    value: number | AttributeModifier | string,
  ) {
    const previous = get(entity, ref);
    if (!previous?.writable)
      throw Error(
        "Attribute cannot be modified on this entity: " + (typeof ref === "string" ? ref : ref.id),
      );
    if (typeof ref === "string" && platform === "java") {
      invoke(
        operation === "base"
          ? "attribute.base"
          : operation === "set"
            ? "attribute.modifier"
            : "attribute.remove",
        {
          id: entity.id,
          attribute: ref,
          ...(operation === "base"
            ? { value }
            : operation === "set"
              ? {
                  modifier: {
                    ...(value as AttributeModifier),
                    id: namespace + ":rw/" + (value as AttributeModifier).id,
                  },
                }
              : { modifierId: namespace + ":rw/" + value }),
        },
      );
    } else {
      const saved = ledger(entity, ref),
        state: Ledger = {
          base: saved?.base ?? previous.base,
          modifiers: [...(saved?.modifiers ?? [])],
        };
      if (operation === "base") {
        const n = value as number;
        if (typeof ref !== "string") {
          const d = definition(ref);
          if (n < (d.min ?? -Infinity) || n > (d.max ?? Infinity))
            throw Error("Attribute base outside declared bounds: " + d.id);
        }
        state.base = n;
      } else if (operation === "set") {
        const m = value as AttributeModifier;
        state.modifiers = state.modifiers.filter((old) => old.id !== m.id);
        state.modifiers.push(m);
      } else state.modifiers = state.modifiers.filter((m) => m.id !== value);
      if (operation === "remove" && state.modifiers.length === (saved?.modifiers.length ?? 0))
        return;
      write(entity, ref, state);
    }
    changed(entity, ref, previous);
  }
  function modifierId(id: string) {
    if (typeof id !== "string" || !/^[a-z0-9_./-]{1,120}$/.test(id))
      throw Error("Invalid modifier id");
    return id;
  }
  const api: AttributeAPI & {
    register(d: AttributeDefinition): void;
    dispose(): void;
    notify(entity: Entity, ref: AttributeRef, previous: AttributeSnapshot): void;
  } = {
    register(d) {
      if (definitions.has(d.id)) throw Error("Duplicate attribute: " + d.id);
      definitions.set(d.id, Object.freeze({ ...d }));
    },
    get,
    setBase(entity, ref, value) {
      if (!Number.isFinite(value)) throw Error("Invalid attribute base");
      modify(entity, ref, "base", value);
    },
    setModifier(entity, ref, modifier) {
      modifierId(modifier.id);
      if (
        !["add", "multiplyBase", "multiplyTotal"].includes(modifier.operation) ||
        !Number.isFinite(modifier.amount) ||
        (modifier.operation === "multiplyTotal" && modifier.amount < -1)
      )
        throw Error("Invalid attribute modifier");
      modify(entity, ref, "set", modifier);
    },
    removeModifier(entity, ref, id) {
      modify(entity, ref, "remove", modifierId(id));
    },
    changed: {
      subscribe(fn) {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
    },
    notify: changed,
    dispose() {
      listeners.clear();
      definitions.clear();
    },
  };
  return api;
}
export function applyBonuses(
  attributes: AttributeAPI,
  platform: StatusPlatform,
  entity: Entity,
  bonuses: readonly AttributeBonus[] | undefined,
  prefix: string,
  level: number,
) {
  for (const [index, bonus] of (bonuses ?? []).entries()) {
    // Java's native effect/enchantment definition owns native attribute modifiers.
    if (platform === "java" && typeof bonus.attribute === "string") continue;
    const id = prefix + "/" + index;
    if (!attributes.get(entity, bonus.attribute)?.writable) continue;
    if (level === 0) attributes.removeModifier(entity, bonus.attribute, id);
    else
      attributes.setModifier(entity, bonus.attribute, {
        id,
        operation: bonus.operation,
        amount: bonus.amount * level,
      });
  }
}
