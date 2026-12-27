import { fields, scriptHooks, type ScriptLocation, type ScriptData } from "./script.mts";
import { createScriptActions, type ScriptClock } from "./script-actions.mts";
import { bindInstance, storedState, type StateSchema } from "./object.mts";
import { blockInteraction } from "./interaction.mts";
import type { BlockSource } from "./content-plan.mts";
import { Composition } from "./ui/composition.mts";
import { screenRenderer, type ContainerScreen } from "./ui/container.mts";
import type { BlockStates, BlockView } from "./block.mts";
import type { Entity, Player, world } from "./runtime.d.mts";
import type { ItemAPI, ItemUseEvent, ItemHand } from "./item.mts";
import type { DataStore, Dimension, Vector3 } from "./game.mts";
import type { PlayerSnapshot } from "./events.mts";

type Location = { readonly position: Vector3; readonly dimension: Dimension };
type Definition = {
  state?: StateSchema;
  states?: BlockStates;
  container?: { screen?: ContainerScreen };
  data?: ScriptData;
  render?(self: { data: ScriptData }): BlockView;
};
type Use = ItemUseEvent & { hand?: ItemHand; token?: string };

export function createScriptRuntime(
  invoke: (op: string, args: Record<string, unknown>) => unknown,
  entity: (identity: { id: string; typeId: string; name?: string }) => Entity,
  itemStore: (args: Record<string, unknown>) => DataStore,
) {
  let clock: ScriptClock,
    spawn: typeof world.spawnParticle,
    items: ItemAPI;
  const actions = createScriptActions(() => clock, stopTransition);
  // Only blocks with a transition in flight retain a composition or a timer.
  const transitions = new Map<string, { composition: Composition; tick: number; timer: number }>();
  function stopTransition(key: string) {
    const entry = transitions.get(key);
    if (!entry) return;
    clock.clearRun(entry.timer);
    transitions.delete(key);
  }
  const player = (value: PlayerSnapshot) =>
    entity({ ...value, typeId: "minecraft:player" }) as Player;

  function locate<T extends Location>(self: T) {
    const methods: Omit<ScriptLocation, keyof Location> = {
      emit(effect) {
        const at = { ...self.position, dimension: self.dimension.id };
        if (typeof effect === "string") spawn(effect, at);
        else spawn(effect, at);
      },
      playSound(sound, options) {
        self.dimension.playSound(sound, self.position, options);
      },
      nearbyEntities(radius, query) {
        return self.dimension.getEntities({ ...query, location: self.position, radius });
      },
    };
    return Object.assign(self, methods);
  }

  function actor(self: Entity) {
    locate(self);
    actions.host(self, { key: "entity/" + self.id, valid: () => self.isAlive });
    self.raycast = (distance) => {
      const dimension = self.dimension,
        direction = self.viewDirection;
      const origin = self.eyePosition;
      const block = dimension.raycastBlock(origin, direction, distance);
      const hit =
        dimension
          .raycastEntities(origin, direction, block?.distance ?? distance)
          .find((h) => h.entity.id !== self.id) ?? block;
      return hit && locate({ ...hit, dimension });
    };
    return self;
  }

  function block(def: Definition, views?: BlockView[]) {
    const screen = def.container?.screen;
    const draw = screen?.render ? screenRenderer(screen) : undefined;
    const hooks = scriptHooks("block", def);
    const events: Record<string, Function> = { ...hooks };
    if (views && !hooks.onPlace) hooks.onPlace = () => {};
    for (const [key, fn] of Object.entries(hooks)) {
      if (!key.startsWith("on")) continue;
      events[key] = (event: {
        block: BlockSource;
        player?: PlayerSnapshot;
        previousTypeId?: string;
      }) => {
        const source = event.block;
        const { dimension, position, typeId } = source;
        const self = locate(Object.create(source) as BlockSource);
        const current = () => dimension.getBlock(position);
        function nativeState() {
          if (!def.states) return {};
          const state = Object.create(null);
          const read = () => {
            const value = current();
            if (value?.typeId !== typeId) throw Error("Block removed: " + typeId);
            return value;
          };
          for (const [name, choices] of Object.entries(def.states)) {
            Object.defineProperty(state, name, {
              enumerable: true,
              get: () => read().states[name] ?? choices[0],
              set(value) {
                if (!choices.includes(value)) throw RangeError("Invalid state: " + typeId + "." + name);
                const cell = read();
                if (cell.states[name] !== value)
                  dimension.setBlock(position, cell, { ...cell.states, [name]: value });
              },
            });
          }
          return Object.preventExtensions(state);
        }
        function refreshScreen(field?: string, previous?: ScriptData[string]) {
          if (!draw || (field && !Object.hasOwn(screen!.state!, field))) return;
          const publish = (values: string[]) => source.data!.set("rw_screen_values", values);
          if (!draw.animated || !field) return publish(draw(data));
          const active = transitions.get(owner);
          const composition = active?.composition ?? new Composition();
          if (!active) draw({ ...data, [field]: previous! }, composition);
          publish(draw(data, composition, active?.tick));
          if (!composition.running) return stopTransition(owner);
          if (active) return;
          const entry = { composition, tick: 0, timer: 0 };
          entry.timer = clock.runInterval(() => {
            try {
              if (current()?.typeId !== typeId) return stopTransition(owner);
              publish(draw(data, composition, ++entry.tick));
            } catch (error) {
              stopTransition(owner);
              throw error;
            }
            if (!composition.running) stopTransition(owner);
          }, 1);
          transitions.set(owner, entry);
        }
        function refresh(field?: string, previous?: ScriptData[string]) {
          refreshScreen(field, previous);
          if (!views) return;
          const view = def.render!(self as unknown as { data: ScriptData });
          const index = views.findIndex((v) => JSON.stringify(v) === JSON.stringify(view));
          if (index < 0) throw Error("Unknown render result for " + typeId);
          const value = current();
          if (value?.typeId !== typeId) throw Error("Block removed: " + typeId);
          const rw_view = "v" + index;
          if (value.states.rw_view !== rw_view)
            dimension.setBlock(position, value, { ...value.states, rw_view });
        }
        const data = fields(
          def.data ?? {},
          () => {
            const store = source.data;
            if (!store) throw Error("Block storage unavailable: " + typeId);
            return store;
          },
          refresh,
        );
        Object.defineProperty(self, "data", { value: data });
        bindInstance(self, def, nativeState());
        const owner = ["block", dimension.id, position.x, position.y, position.z, typeId].join("/");
        const start = actions.host(self, {
          key: owner,
          valid: () => current()?.typeId === typeId,
        });
        if (key === "onPlace") {
          actions.cancelOwner(owner);
          refresh();
        }
        start((context) => {
          if (key === "onInteract") {
            const actor = player(event.player!);
            return fn(context, actor, blockInteraction(actor));
          }
          return fn(context, key === "onPlace" ? event.previousTypeId : event);
        });
      };
    }
    return { ...def, events };
  }

  function item(def: Definition) {
    const hooks = scriptHooks("item", def);
    const events: Record<string, Function> = { ...hooks };
    for (const [key, fn] of Object.entries(hooks)) {
      if (!key.startsWith("on")) continue;
      events[key] = (event: Use) => {
        const actor = player(event.player);
        if (!["onUse", "onUseOnBlock", "onHitEntity", "onMineBlock"].includes(key)) {
          const result = fn(event.item, actor, event);
          if (result) void Promise.resolve(result);
          return;
        }
        const { hand = "mainhand", token } = event;
        const args = { id: actor.id, typeId: event.item.typeId, hand, token };
        const valid = () => !!invoke("itemData.valid", args);
        function check() {
          if (!token || !valid()) throw Error("Item is no longer held: " + args.typeId);
        }
        const self = locate({
          ...event.item,
          get dimension() {
            return actor.dimension;
          },
          get position() {
            return actor.position;
          },
          data: fields(def.data ?? {}, () => itemStore(args)),
          damage(amount: number) {
            check();
            return items.damageHeld(actor, amount, hand);
          },
          repair(amount: number) {
            check();
            return items.repairHeld(actor, amount, hand);
          },
        });
        bindInstance(self, def, storedState(def.state ?? {}, () => itemStore(args)));
        const start = actions.host(self, {
          key: ["item", actor.id, hand, token ?? args.typeId].join("/"),
          valid,
        });
        start((context) => fn(context, actor, event));
      };
    }
    return { ...def, events };
  }

  return {
    get clock() { return clock; },
    actor,
    block,
    item,
    projectile(def: Definition) {
      return { ...def, events: { ...scriptHooks("projectile", def) } };
    },
    install(system: typeof clock, emit: typeof spawn, api: ItemAPI) {
      clock = system;
      spawn = emit;
      items = api;
    },
    dispose() {
      for (const key of transitions.keys()) stopTransition(key);
      actions.dispose();
    },
  };
}
