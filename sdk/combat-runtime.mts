import { validateDamageType } from "./combat.mts";
import type {
  CombatAPI,
  BeforeCombatDamage,
  DamageResult,
  DamageTypeDefinition,
  DamageCategory,
  CombatSignal,
} from "./combat.mts";
import type { Entity } from "./runtime.d.mts";
import type { EventListener } from "./events.mts";

const categories = ["physical", "magic", "other"];
function amount(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 1e9) throw Error("Invalid damage amount");
  return value;
}
function assertSync(value: unknown) {
  if (value && typeof (value as PromiseLike<unknown>).then === "function")
    throw Error("Combat callbacks must be synchronous");
}
function signal<T>() {
  const listeners = new Set<EventListener<T>>();
  const api: CombatSignal<T> = Object.freeze({
    subscribe(listener: EventListener<T>) {
      if (typeof listener !== "function") throw Error("Expected damage listener");
      const entry: EventListener<T> = (event) => listener(event);
      listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },
  });
  return {
    api,
    emit(event: T) {
      for (const listener of [...listeners])
        if (listeners.has(listener)) assertSync(listener(event));
    },
    clear() {
      listeners.clear();
    },
  };
}
export function createCombat(
  namespace: string,
  random: () => number = Math.random,
): CombatAPI & { register(type: DamageTypeDefinition): void; dispose(): void } {
  const types = new Map<string, DamageTypeDefinition>(),
    before = signal<BeforeCombatDamage>(),
    after = signal<DamageResult>();
  function defined(type: DamageTypeDefinition) {
    const entry = types.get(type.id);
    if (!entry) throw Error("Unregistered damage type: " + type.id);
    return entry;
  }
  function key(type: DamageCategory | DamageTypeDefinition) {
    if (typeof type === "string") {
      if (!categories.includes(type)) throw Error("Invalid damage category");
      return "combat.resistance.category." + type;
    }
    return "combat.resistance.type." + defined(type).id;
  }
  function getResistance(target: Entity, type: DamageCategory | DamageTypeDefinition) {
    return target.data.get<number>(key(type)) ?? 0;
  }
  return Object.freeze<CombatAPI & { register(type: DamageTypeDefinition): void; dispose(): void }>(
    {
      register(type) {
        validateDamageType(type);
        if (types.has(type.id)) throw Error("Duplicate damage type: " + type.id);
        types.set(type.id, Object.freeze({ ...type }));
      },
      beforeDamage: before.api,
      afterDamage: after.api,
      setResistance(target, type, resistance) {
        if (!Number.isFinite(resistance) || resistance < -1 || resistance > 1)
          throw Error("Resistance must be between -1 and 1");
        const name = key(type);
        if (resistance === 0) target.data.delete(name);
        else target.data.set(name, resistance);
      },
      getResistance,
      deal(target, request) {
        const type = defined(request.type),
          baseAmount = amount(request.amount),
          options = request.critical;
        if (
          options &&
          (!Number.isFinite(options.chance) ||
            options.chance < 0 ||
            options.chance > 1 ||
            !Number.isFinite(options.multiplier ?? 1.5) ||
            (options.multiplier ?? 1.5) < 1 ||
            (options.multiplier ?? 1.5) > 100)
        )
          throw Error("Invalid critical hit configuration");
        const critical =
          !!options && (options.chance === 1 || (options.chance > 0 && random() < options.chance));
        let calculated = amount(
            baseAmount *
              (critical ? (options!.multiplier ?? 1.5) : 1) *
              (1 - getResistance(target, type.category)) *
              (1 - getResistance(target, type)),
          ),
          canceled = false,
          active = true;
        const details = { target, source: request.source, type, baseAmount, critical };
        const event: BeforeCombatDamage = Object.freeze({
          ...details,
          get amount() {
            return calculated;
          },
          get canceled() {
            return canceled;
          },
          setAmount(value: number) {
            if (!active) throw Error("Damage modification must be synchronous");
            calculated = amount(value);
          },
          cancel() {
            if (!active) throw Error("Damage cancellation must be synchronous");
            canceled = true;
          },
        });
        try {
          before.emit(event);
        } finally {
          active = false;
        }
        let applied = false,
          healthLost: number | undefined;
        if (!canceled && calculated > 0) {
          const healthBefore = target.health;
          applied = target.damage(calculated, {
            source: request.source,
            cause: type.cause ?? "generic",
            damageType: namespace + ":" + type.id,
          });
          try {
            const healthAfter = target.health;
            if (healthBefore !== undefined && healthAfter !== undefined)
              healthLost = Math.max(0, healthBefore - healthAfter);
          } catch {
            /* Target may have been removed by a lethal hit. */
          }
        }
        const result: DamageResult = Object.freeze({
          ...details,
          amount: calculated,
          canceled,
          applied,
          ...(healthLost === undefined ? {} : { healthLost }),
        });
        after.emit(result);
        return result;
      },
      dispose() {
        before.clear();
        after.clear();
        types.clear();
      },
    },
  );
}
