import type { Entity, Player } from "./runtime.d.mts";
import type { Dimension, DataValue } from "./game.mts";
import type { GameEventBus, Unsubscribe } from "./events.mts";
import type {
  EffectAPI,
  EffectDefinition,
  EffectSnapshot,
  EffectEvent,
  EffectRemoveEvent,
} from "./effects.mts";
import type {
  EnchantmentAPI,
  EnchantmentDefinition,
  EnchantmentSlot,
  EnchantmentLevel,
} from "./enchantments.mts";
import type { AttributeBonus, AttributeRef, AttributeSnapshot } from "./attributes.mts";
import { createAttributes, applyBonuses, assertSync } from "./attribute-runtime.mts";
import type { StatusInvoke, StatusPlatform } from "./attribute-runtime.mts";

interface StatusWorld {
  getEntity(id: string): Entity | undefined;
  getPlayers(): Player[];
  getDimension(id: "overworld" | "nether" | "end"): Dimension;
}
interface StatusSystem {
  runInterval(callback: () => void, ticks: number): number;
  clearRun(id: number): void;
}
export interface EnchantmentPlan {
  id: string;
  slot: EnchantmentSlot;
  items: readonly string[];
  maxLevel: number;
}
interface EffectState {
  id: string;
  stacks: number;
  expires: number;
  sourceId?: string;
}
interface Equipped {
  id: string;
  slot: EnchantmentSlot;
  level: number;
}
interface NativeEnchantments {
  itemId: string;
  levels: EnchantmentLevel[];
}
const slots: EnchantmentSlot[] = ["mainhand", "offhand", "head", "chest", "legs", "feet"];
const key = "rw.effects.active",
  equipmentKey = "rw.enchantments.equipped";
const limit = 20_000_000;
export function createStatusRuntime(
  namespace: string,
  platform: StatusPlatform,
  world: StatusWorld,
  system: StatusSystem,
  events: GameEventBus,
  invoke: StatusInvoke,
  plans: readonly EnchantmentPlan[],
) {
  const attributes = createAttributes(namespace, platform, invoke),
    effectTypes = new Map<string, EffectDefinition>(),
    enchantTypes = new Map<string, EnchantmentDefinition>(),
    planMap = new Map(plans.map((p) => [p.id, p]));
  const active = new Map<string, EffectState[]>(),
    equipped = new Map<string, Equipped[]>(),
    subscriptions: Unsubscribe[] = [];
  let timer: number | undefined,
    initialized = false,
    ticks = 0;
  function time() {
    return Number(invoke("status.tick", {}));
  }
  function effectType(value: EffectDefinition) {
    const result = effectTypes.get(value.id);
    if (!result) throw Error("Unregistered effect: " + value.id);
    return result;
  }
  function enchantType(value: EnchantmentDefinition) {
    const result = enchantTypes.get(value.id);
    if (!result) throw Error("Unregistered enchantment: " + value.id);
    return result;
  }
  function read(entity: Entity): EffectState[] {
    return (entity.data.get(key) as unknown as EffectState[] | undefined) ?? [];
  }
  function states(entity: Entity) {
    return active.get(entity.id) ?? read(entity);
  }
  function store(entity: Entity, list: EffectState[]) {
    if (list.length) {
      entity.data.set(key, list as unknown as DataValue);
      active.set(entity.id, list);
    } else {
      entity.data.delete(key);
      active.delete(entity.id);
    }
  }
  function snapshot(state: EffectState, now: number): EffectSnapshot {
    return {
      id: namespace + ":" + state.id,
      stacks: state.stacks,
      remainingTicks: Math.max(0, state.expires - now),
    };
  }
  function payload(entity: Entity, state: EffectState, now: number): EffectEvent {
    return {
      entity,
      effect: snapshot(state, now),
      ...(state.sourceId ? { source: world.getEntity(state.sourceId) } : {}),
    };
  }
  function nativeEffect(entity: Entity, id: string) {
    return invoke("effect.get", { id: entity.id, typeId: namespace + ":" + id }) as {
      duration: number;
      amplifier: number;
    } | null;
  }
  function nativeState(entity: Entity, id: string, now: number): EffectState | undefined {
    if (platform !== "java") return undefined;
    const native = nativeEffect(entity, id);
    if (!native) return undefined;
    return {
      id,
      stacks: native.amplifier + 1,
      expires: now + (native.duration === -1 ? limit : native.duration),
    };
  }
  function captureNative(entity: Entity, bonuses: readonly AttributeBonus[] | undefined) {
    const previous = new Map<AttributeRef, AttributeSnapshot>();
    if (platform === "java")
      for (const bonus of bonuses ?? [])
        if (typeof bonus.attribute === "string" && !previous.has(bonus.attribute)) {
          const snapshot = attributes.get(entity, bonus.attribute);
          if (snapshot) previous.set(bonus.attribute, snapshot);
        }
    return () => {
      for (const [ref, snapshot] of previous) attributes.notify(entity, ref, snapshot);
    };
  }
  function setNative(entity: Entity, state: EffectState, now: number) {
    return (
      platform !== "java" ||
      !!invoke("effect.set", {
        id: entity.id,
        typeId: namespace + ":" + state.id,
        duration: Math.max(1, state.expires - now),
        amplifier: state.stacks - 1,
      })
    );
  }
  function clearEffect(
    entity: Entity,
    state: EffectState,
    reason: EffectRemoveEvent["reason"],
    now: number,
  ) {
    const definition = effectTypes.get(state.id);
    if (!definition) {
      store(
        entity,
        states(entity).filter((s) => s.id !== state.id),
      );
      return;
    }
    const notify = captureNative(entity, definition.modifiers);
    if (platform === "java" && reason !== "native")
      invoke("effect.remove", { id: entity.id, typeId: namespace + ":" + state.id });
    applyBonuses(attributes, platform, entity, definition.modifiers, "effect/" + state.id, 0);
    store(
      entity,
      states(entity).filter((s) => s.id !== state.id),
    );
    notify();
    assertSync(definition.events?.onRemove?.({ ...payload(entity, state, now), reason }));
  }
  function resume(entity: Entity) {
    if (active.has(entity.id)) return;
    const saved = read(entity);
    if (!saved.length) return;
    const now = time();
    active.set(entity.id, saved);
    for (const state of saved) {
      const d = effectTypes.get(state.id);
      if (!d || state.expires <= now) clearEffect(entity, state, "expired", now);
      else {
        if (platform === "java" && !nativeEffect(entity, state.id)) {
          clearEffect(entity, state, "native", now);
          continue;
        }
        if (platform === "java") setNative(entity, state, now);
        applyBonuses(attributes, platform, entity, d.modifiers, "effect/" + state.id, state.stacks);
      }
    }
  }
  function start() {
    if (timer !== undefined) return;
    timer = system.runInterval(tick, 1);
    if (events.entity.load.supported)
      subscriptions.push(
        events.entity.load.subscribe(({ entity }) => {
          const live = world.getEntity(entity.id);
          if (live) resume(live);
        }),
      );
    if (events.player.join.supported)
      subscriptions.push(
        events.player.join.subscribe(({ player }) => {
          const live = world.getEntity(player.id);
          if (live) resume(live);
        }),
      );
    if (events.entity.death.supported)
      subscriptions.push(
        events.entity.death.subscribe(({ entity }) => {
          const live = world.getEntity(entity.id);
          if (live)
            for (const state of [...states(live)]) clearEffect(live, state, "death", time());
          active.delete(entity.id);
        }),
      );
  }
  function tick() {
    ticks++;
    if (!initialized) {
      initialized = true;
      if (effectTypes.size)
        for (const dim of ["overworld", "nether", "end"] as const)
          for (const entity of world.getDimension(dim).getEntities()) resume(entity);
    }
    if (active.size) {
      const now = time();
      for (const [id, list] of [...active]) {
        const entity = world.getEntity(id);
        if (!entity) {
          active.delete(id);
          continue;
        }
        for (const state of [...list]) {
          if (!active.get(id)?.includes(state)) continue;
          if (now >= state.expires) {
            clearEffect(entity, state, "expired", now);
            continue;
          }
          const d = effectTypes.get(state.id);
          if (!d) continue;
          if (platform === "java" && ticks % 5 === 0 && !nativeEffect(entity, state.id)) {
            clearEffect(entity, state, "native", now);
            continue;
          }
          if (d.events?.onTick && now % (d.tickInterval ?? 20) === 0)
            assertSync(d.events.onTick(payload(entity, state, now)));
        }
      }
    }
    if (enchantTypes.size && ticks % 5 === 0) {
      const players = world.getPlayers(),
        seen = new Set(players.map((p) => p.id));
      for (const p of players) refreshEquipment(p);
      for (const id of equipped.keys()) if (!seen.has(id)) equipped.delete(id);
    }
  }
  const effects: EffectAPI & { register(d: EffectDefinition): void } = {
    register(d) {
      if (effectTypes.has(d.id)) throw Error("Duplicate effect: " + d.id);
      effectTypes.set(d.id, d);
      start();
    },
    apply(entity, value, options = {}) {
      const d = effectType(value),
        duration = options.durationTicks ?? d.durationTicks,
        stack = options.stacks ?? 1,
        max = d.maxStacks ?? 1;
      if (
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > limit ||
        !Number.isInteger(stack) ||
        stack < 1 ||
        stack > max
      )
        throw Error("Invalid effect duration or stacks");
      const now = time();
      let previous = states(entity).find((s) => s.id === d.id);
      if (previous && previous.expires <= now) {
        clearEffect(entity, previous, "expired", now);
        previous = undefined;
      }
      previous ??= nativeState(entity, d.id, now);
      const remaining = previous ? previous.expires - now : 0,
        policy = d.stacking ?? "refresh";
      const stacks =
        !previous || policy === "replace"
          ? stack
          : policy === "stack"
            ? Math.min(max, previous.stacks + stack)
            : Math.min(max, Math.max(previous.stacks, stack));
      const durationTicks =
        !previous || policy === "replace"
          ? duration
          : policy === "extend"
            ? Math.min(limit, remaining + duration)
            : Math.max(remaining, duration);
      const state: EffectState = {
        id: d.id,
        stacks,
        expires: now + durationTicks,
        ...(options.source
          ? { sourceId: options.source.id }
          : previous?.sourceId
            ? { sourceId: previous.sourceId }
            : {}),
      };
      const notify = captureNative(entity, d.modifiers);
      if (!setNative(entity, state, now)) return undefined;
      applyBonuses(attributes, platform, entity, d.modifiers, "effect/" + d.id, stacks);
      store(entity, [...states(entity).filter((s) => s.id !== d.id), state]);
      notify();
      if (previous)
        assertSync(
          d.events?.onRefresh?.({
            ...payload(entity, state, now),
            previous: snapshot(previous, now),
          }),
        );
      else assertSync(d.events?.onApply?.(payload(entity, state, now)));
      return snapshot(state, now);
    },
    get(entity, value) {
      const d = effectType(value),
        now = time(),
        state = states(entity).find((s) => s.id === d.id);
      if (!state) {
        const native = nativeState(entity, d.id, now);
        return native ? snapshot(native, now) : undefined;
      }
      if (state.expires <= now) {
        clearEffect(entity, state, "expired", now);
        return undefined;
      }
      return snapshot(state, now);
    },
    list(entity) {
      const now = time();
      const list = states(entity)
        .filter((s) => s.expires > now)
        .map((s) => snapshot(s, now));
      if (platform === "java")
        for (const id of effectTypes.keys()) {
          if (list.some((s) => s.id === namespace + ":" + id)) continue;
          const state = nativeState(entity, id, now);
          if (state) list.push(snapshot(state, now));
        }
      return list;
    },
    remove(entity, value) {
      const d = effectType(value),
        state = states(entity).find((s) => s.id === d.id) ?? nativeState(entity, d.id, time());
      if (!state)
        return (
          platform === "java" &&
          !!invoke("effect.remove", { id: entity.id, typeId: namespace + ":" + d.id })
        );
      clearEffect(entity, state, "removed", time());
      return true;
    },
  };
  function item(entity: Entity, slot: EnchantmentSlot) {
    if (!slots.includes(slot)) throw Error("Invalid enchantment slot");
    return invoke("enchantment.list", { id: entity.id, slot }) as NativeEnchantments | null;
  }
  function refreshEquipment(entity: Entity) {
    const restored = !equipped.has(entity.id);
    const old =
        equipped.get(entity.id) ??
        (entity.data.get(equipmentKey) as unknown as Equipped[] | undefined) ??
        [],
      current: Equipped[] = [];
    for (const slot of new Set(plans.map((p) => p.slot))) {
      const stack = item(entity, slot);
      for (const level of stack?.levels ?? []) {
        const id = level.id.startsWith(namespace + ":") ? level.id.slice(namespace.length + 1) : "";
        const p = planMap.get(id);
        if (p?.slot === slot && p.items.includes(stack!.itemId) && enchantTypes.has(id))
          current.push({ id, slot, level: level.level });
      }
    }
    const same = (a: Equipped, b: Equipped) =>
      a.id === b.id && a.slot === b.slot && a.level === b.level;
    for (const value of old)
      if (!current.some((c) => same(c, value))) {
        const d = enchantTypes.get(value.id);
        if (d) {
          applyBonuses(
            attributes,
            platform,
            entity,
            d.modifiers,
            "enchant/" + value.id + "/" + value.slot,
            0,
          );
          assertSync(
            d.events?.onUnequip?.({ entity, slot: value.slot, level: value.level, enchantment: d }),
          );
        }
      }
    for (const value of current) {
      const newlyEquipped = !old.some((o) => same(o, value));
      if (!newlyEquipped && !restored) continue;
      const d = enchantTypes.get(value.id)!;
      applyBonuses(
        attributes,
        platform,
        entity,
        d.modifiers,
        "enchant/" + value.id + "/" + value.slot,
        value.level,
      );
      if (newlyEquipped)
        assertSync(
          d.events?.onEquip?.({ entity, slot: value.slot, level: value.level, enchantment: d }),
        );
    }
    equipped.set(entity.id, current);
    if (old.length !== current.length || old.some((o) => !current.some((c) => same(o, c)))) {
      if (current.length) entity.data.set(equipmentKey, current as unknown as DataValue);
      else entity.data.delete(equipmentKey);
    }
  }
  let hitSubscribed = false;
  const enchantments: EnchantmentAPI & { register(d: EnchantmentDefinition): void } = {
    register(d) {
      if (enchantTypes.has(d.id)) throw Error("Duplicate enchantment: " + d.id);
      enchantTypes.set(d.id, d);
      start();
      if (d.events?.onHit && !hitSubscribed && events.entity.hurt.after.supported) {
        hitSubscribed = true;
        subscriptions.push(
          events.entity.hurt.after.subscribe((event) => {
            if (
              !event.source ||
              ![
                "player",
                "mob",
                "entityAttack",
                "player_attack",
                "mob_attack",
                "entity_attack",
              ].includes(event.cause)
            )
              return;
            const owner = world.getEntity(event.source.id),
              target = world.getEntity(event.entity.id);
            if (!owner || !target) return;
            for (const value of item(owner, "mainhand")?.levels ?? []) {
              const d = enchantTypes.get(value.id.slice(namespace.length + 1));
              if (value.id.startsWith(namespace + ":") && d?.events?.onHit)
                assertSync(
                  d.events.onHit({
                    entity: owner,
                    slot: "mainhand",
                    level: value.level,
                    enchantment: d,
                    target,
                    damage: event.amount,
                  }),
                );
            }
          }),
        );
      }
    },
    apply(entity, value, level, slot = planMap.get(value.id)?.slot ?? "mainhand") {
      const d = enchantType(value),
        p = planMap.get(d.id),
        stack = item(entity, slot);
      if (!Number.isInteger(level) || level < 1 || level > d.maxLevel)
        throw Error("Invalid enchantment level");
      if (!p || !stack || !p.items.includes(stack.itemId)) return false;
      const notify = captureNative(entity, d.modifiers);
      if (
        !invoke("enchantment.set", {
          id: entity.id,
          slot,
          typeId: namespace + ":" + d.id,
          level,
          displayName: d.displayName ?? d.id,
        })
      )
        return false;
      refreshEquipment(entity);
      notify();
      assertSync(d.events?.onApply?.({ entity, slot, level, enchantment: d }));
      return true;
    },
    remove(entity, value, slot = planMap.get(value.id)?.slot ?? "mainhand") {
      const d = enchantType(value),
        level = item(entity, slot)?.levels.find((e) => e.id === namespace + ":" + d.id)?.level ?? 0;
      if (!level) return false;
      const notify = captureNative(entity, d.modifiers);
      if (
        !invoke("enchantment.set", {
          id: entity.id,
          slot,
          typeId: namespace + ":" + d.id,
          level: 0,
          displayName: d.displayName ?? d.id,
        })
      )
        return false;
      refreshEquipment(entity);
      notify();
      assertSync(d.events?.onRemove?.({ entity, slot, level, enchantment: d }));
      return true;
    },
    get(entity, value, slot = planMap.get(value.id)?.slot ?? "mainhand") {
      const d = enchantType(value);
      return item(entity, slot)?.levels.find((v) => v.id === namespace + ":" + d.id)?.level ?? 0;
    },
    list(entity, slot = "mainhand") {
      return item(entity, slot)?.levels ?? [];
    },
  };
  return {
    attributes,
    effects,
    enchantments,
    applyEnchantmentById(entity: Entity, id: string, level: number, slot?: EnchantmentSlot) {
      const localId = id.startsWith(namespace + ":") ? id.slice(namespace.length + 1) : id;
      const definition = enchantTypes.get(localId),
        plan = planMap.get(localId);
      if (!definition || !plan) return false;
      return level === 0
        ? enchantments.remove(entity, definition, slot ?? plan.slot)
        : enchantments.apply(entity, definition, level, slot ?? plan.slot);
    },
    dispose() {
      if (timer !== undefined) system.clearRun(timer);
      for (const unsubscribe of subscriptions) unsubscribe();
      active.clear();
      equipped.clear();
      attributes.dispose();
    },
  };
}
