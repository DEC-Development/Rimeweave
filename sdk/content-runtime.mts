import type { BlockCallbacks, BlockDefinition } from "./block.mts";
import type {
  ItemCallbacks,
  ItemDefinition,
  EquipmentSlot,
  ItemEquipmentEvent,
  ItemSnapshot,
} from "./item.mts";
import type { GameEventBus, Unsubscribe, PlayerSnapshot } from "./events.mts";

export type ContentKind = "block" | "item";
export type NativeContentHook =
  | "onPlace"
  | "onInteract"
  | "onUse"
  | "onUseOnBlock"
  | "onHitEntity"
  | "onMineBlock"
  | "onConsume"
  | "onUseComplete";
export interface ContentNotification {
  readonly kind: ContentKind;
  readonly id: string;
  readonly hook: NativeContentHook;
  readonly data: object;
}
export interface EquipmentSnapshot {
  readonly player: PlayerSnapshot;
  readonly slot: EquipmentSlot;
  readonly item?: ItemSnapshot;
}
export interface ContentSource {
  register(kind: ContentKind, id: string, hooks: NativeContentHook[]): void;
  watch(enabled: boolean): void;
  drain(): ContentNotification[];
  equipment?(slots: readonly EquipmentSlot[]): EquipmentSnapshot[];
}

const blockHooks = ["onPlace", "onInteract"] as const;
const itemHooks = [
  "onUse",
  "onUseOnBlock",
  "onHitEntity",
  "onMineBlock",
  "onConsume",
  "onUseComplete",
] as const;

/** Code bindings are registered once per definition and share one native notification pump. */
export function createContentBindings(
  namespace: string,
  events: GameEventBus,
  system: {
    runInterval(callback: () => void, ticks: number): number;
    clearRun(handle: number): void;
  },
  source: ContentSource,
) {
  const handlers = new Map<string, (data: object) => unknown>(),
    ids = new Set<string>();
  const subscriptions: Unsubscribe[] = [];
  let timer: number | undefined;
  const equipmentCallbacks = new Map<string, Pick<ItemCallbacks, "onEquip" | "onUnequip">>();
  const slots = new Set<EquipmentSlot>();
  let equipped = new Map<string, EquipmentSnapshot>();
  function startPump() {
    if (timer !== undefined) return;
    source.watch(true);
    timer = system.runInterval(() => {
      for (const notification of source.drain()) {
        const handler = handlers.get(
          `${notification.kind}/${notification.id}/${notification.hook}`,
        );
        assertSync(handler?.(notification.data));
      }
      if (slots.size) {
        const current = new Map<string, EquipmentSnapshot>();
        for (const snapshot of source.equipment!([...slots])) {
          const key = snapshot.player.id + "/" + snapshot.slot;
          current.set(key, snapshot);
          const previous = equipped.get(key);
          // A first observation establishes a baseline, including players joining with armor.
          if (!previous || previous.item?.typeId === snapshot.item?.typeId) continue;
          if (previous.item) notifyEquipment("onUnequip", previous, previous.item);
          if (snapshot.item) notifyEquipment("onEquip", snapshot, snapshot.item);
        }
        equipped = current;
      }
    }, 1);
  }
  function assertSync(result: unknown) {
    if (result && typeof (result as PromiseLike<unknown>).then === "function")
      throw Error("Content hooks must be synchronous");
  }
  function notifyEquipment(
    hook: "onEquip" | "onUnequip",
    snapshot: EquipmentSnapshot,
    item: ItemSnapshot,
  ) {
    const event: ItemEquipmentEvent = { player: snapshot.player, slot: snapshot.slot, item };
    assertSync(equipmentCallbacks.get(item.typeId)?.[hook]?.(Object.freeze(event)));
  }
  function register(
    kind: ContentKind,
    id: string,
    callbacks: BlockCallbacks | ItemCallbacks | undefined,
    hooks: readonly NativeContentHook[],
  ) {
    const typeId = namespace + ":" + id;
    if (ids.has(typeId)) throw Error("Content already registered: " + typeId);
    ids.add(typeId);
    if (!callbacks) return;
    const native: NativeContentHook[] = [];
    for (const hook of hooks) {
      const listener = (callbacks as Record<string, ((data: object) => unknown) | undefined>)[hook];
      if (listener) {
        native.push(hook);
        handlers.set(`${kind}/${typeId}/${hook}`, listener);
      }
    }
    if (!native.length) return;
    source.register(kind, typeId, native);
    startPump();
  }
  return {
    block(definition: BlockDefinition) {
      register("block", definition.id, definition.events, blockHooks);
      const typeId = namespace + ":" + definition.id;
      if (definition.events?.beforeInteract)
        subscriptions.push(
          events.block.interact.before.subscribe((event) => {
            if (event.block.typeId === typeId) return definition.events!.beforeInteract!(event);
          }),
        );
      if (definition.events?.beforeBreak)
        subscriptions.push(
          events.block.break.before.subscribe((event) => {
            if (event.block.typeId === typeId) return definition.events!.beforeBreak!(event);
          }),
        );
      if (definition.events?.afterBreak)
        subscriptions.push(
          events.block.break.after.subscribe((event) => {
            if (event.block.typeId === typeId) return definition.events!.afterBreak!(event);
          }),
        );
    },
    item(definition: ItemDefinition) {
      register("item", definition.id, definition.events, itemHooks);
      const typeId = namespace + ":" + definition.id;
      if (definition.equipment && (definition.events?.onEquip || definition.events?.onUnequip)) {
        if (!source.equipment) throw Error("Equipment events unavailable");
        equipmentCallbacks.set(typeId, definition.events);
        slots.add(definition.equipment.slot);
        startPump();
      }
      if (definition.events?.beforeUse)
        subscriptions.push(
          events.item.use.before.subscribe((event) => {
            if (event.item.typeId === typeId) return definition.events!.beforeUse!(event);
          }),
        );
    },
    dispose() {
      for (const unsubscribe of subscriptions) unsubscribe();
      subscriptions.length = 0;
      if (timer !== undefined) {
        system.clearRun(timer);
        source.watch(false);
        timer = undefined;
      }
      handlers.clear();
      ids.clear();
      equipmentCallbacks.clear();
      slots.clear();
      equipped.clear();
    },
  };
}
