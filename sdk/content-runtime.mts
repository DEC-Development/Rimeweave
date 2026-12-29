import type { ItemPlan, BlockPlan, ProjectilePlan, BlockSource, BlockCallbacks, ItemCallbacks } from "./content-plan.mts";
import type { Dimension, DimensionId } from "./game.mts";
import type { BlockSnapshot } from "./events.mts";
import type {
  EquipmentSlot,
  ItemEquipmentEvent,
  ItemSnapshot,
  ItemAPI,
  ItemHand,
  ProjectileCallbacks,
} from "./item.mts";
import type { GameEventBus, Unsubscribe, PlayerSnapshot } from "./events.mts";
import { normalizeEventDimensions } from "./event-runtime.mts";

export type ContentKind = "block" | "item" | "projectile";
export type NativeContentHook =
  | "onPlace"
  | "onRandomTick"
  | "onTick"
  | "onInteract"
  | "onContainerChange"
  | "onUse"
  | "onUseOnBlock"
  | "onHitEntity"
  | "onMineBlock"
  | "onConsume"
  | "onUseComplete"
  | "onDurabilityChange"
  | "onBreak"
  | "onRepair"
  | "onChargeStart"
  | "onChargeRelease"
  | "onLaunch"
  | "onHitBlock";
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
  /** The engine places blocks and entities without an item use component. */
  nativePlacement?: boolean;
  register(kind: ContentKind, id: string, hooks: NativeContentHook[]): void;
  watch(enabled: boolean): void;
  drain(): ContentNotification[];
  held?(playerId: string, hand: ItemHand): ItemSnapshot | undefined;
  equipment?(slots: readonly EquipmentSlot[]): EquipmentSnapshot[];
  dimension?(id: DimensionId): Dimension;
}

const blockHooks = ["onPlace", "onInteract", "onRandomTick", "onTick", "onContainerChange"] as const;
const itemHooks = [
  "onUse",
  "onUseOnBlock",
  "onHitEntity",
  "onMineBlock",
  "onConsume",
  "onUseComplete",
  "onDurabilityChange",
  "onBreak",
  "onRepair",
  "onChargeStart",
  "onChargeRelease",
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
        assertSync(handler?.(normalizeEventDimensions(notification.data)));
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
    callbacks: BlockCallbacks | ItemCallbacks | ProjectileCallbacks | undefined,
    hooks: readonly NativeContentHook[],
  ) {
    const typeId = namespace + ":" + id;
    const registrationId = (kind === "projectile" ? "projectile/" : "") + typeId;
    if (ids.has(registrationId)) throw Error("Content already registered: " + typeId);
    ids.add(registrationId);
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
    projectile(definition: ProjectilePlan) {
      register("projectile", definition.id, definition.events, [
        "onLaunch",
        "onHitEntity",
        "onHitBlock",
      ]);
    },
    block(definition: BlockPlan) {
      const callbacks:BlockCallbacks={...definition.events};
      const nativeCallbacks:Record<string,(data:any)=>void>={};
      for(const hook of blockHooks){
        const original=callbacks[hook] as ((event:any)=>unknown)|undefined;
        if (!original) continue;
        nativeCallbacks[hook] = event => {
          const snapshot: BlockSnapshot = event.block;
          const dimension = source.dimension!(snapshot.dimensionId);
          const position = { x: snapshot.x, y: snapshot.y, z: snapshot.z };
          const block: BlockSource = {
            ...snapshot, dimension, position,
            get redstonePower() { return dimension.getRedstonePower(position); },
            get data() { return dimension.getBlockEntity(position)?.data; },
            get inventory() { return dimension.getInventory(position); },
          };
          assertSync(original({ ...event, block }));
        };
      }
      register("block", definition.id, nativeCallbacks as BlockCallbacks, blockHooks);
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
    item(definition: ItemPlan) {
      const nativePlacer = source.nativePlacement && (definition.blockPlacer || definition.entityPlacer);
      register("item", definition.id, definition.events, nativePlacer ? [] : itemHooks);
      const typeId = namespace + ":" + definition.id;
      if (definition.equipment && (definition.events?.onEquip || definition.events?.onUnequip)) {
        if (!source.equipment) throw Error("Equipment events unavailable");
        equipmentCallbacks.set(typeId, definition.events);
        slots.add(definition.equipment.slot);
        startPump();
      }
      if (definition.events?.beforeMine) {
        if (!source.held) throw Error("Mining callbacks require held item access");
        subscriptions.push(
          events.block.break.before.subscribe((event) => {
            const item = source.held!(event.player.id, "mainhand");
            if (item?.typeId === typeId)
              return definition.events!.beforeMine!(
                Object.freeze({
                  player: event.player,
                  block: event.block,
                  item,
                  get canceled() {
                    return event.canceled;
                  },
                  cancel() {
                    event.cancel();
                  },
                }),
              );
          }),
        );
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

/** Common validation for script operations on the actual held item. */
export function createItemAPI(source: {
  held(playerId: string, hand: ItemHand): ItemSnapshot | undefined;
  changeHeld(playerId: string, hand: ItemHand, amount: number, repair: boolean): number;
}): ItemAPI {
  function identity(player: Pick<PlayerSnapshot, "id"> | string, hand: ItemHand) {
    const id = typeof player === "string" ? player : player.id;
    if (typeof id !== "string" || !id || /[\t\r\n]/.test(id))
      throw Error("Invalid player identifier");
    if (hand !== "mainhand" && hand !== "offhand") throw Error("Invalid item hand");
    return id;
  }
  function change(
    player: Pick<PlayerSnapshot, "id"> | string,
    amount: number,
    hand: ItemHand,
    repair: boolean,
  ) {
    const id = identity(player, hand);
    if (!Number.isInteger(amount) || amount < 1 || amount > 32767)
      throw Error("Expected a positive integer durability amount");
    return source.changeHeld(id, hand, amount, repair);
  }
  return Object.freeze<ItemAPI>({
    getHeld(player, hand = "mainhand") {
      return source.held(identity(player, hand), hand);
    },
    damageHeld(player, amount, hand = "mainhand") {
      return change(player, amount, hand, false);
    },
    repairHeld(player, amount, hand = "mainhand") {
      return change(player, amount, hand, true);
    },
  });
}
