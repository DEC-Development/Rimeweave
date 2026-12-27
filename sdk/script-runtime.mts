import {
  fields,
  scriptHooks,
  type ScriptLocation,
  type ScriptResult,
  type ScriptActionOptions,
  type ScriptData,
} from "./script.mts";
import type { BlockSource } from "./content-plan.mts";
import { Composition } from "./ui/composition.mts";
import { screenRenderer, type ContainerScreen } from "./ui/container.mts";
import type { BlockView } from "./block.mts";
import type { Entity, Player, system, world } from "./runtime.d.mts";
import type { ItemAPI, ItemUseEvent, ItemHand } from "./item.mts";
import type { DataStore, Dimension, Vector3 } from "./game.mts";
import type { PlayerSnapshot } from "./events.mts";

type Owner = { key: string; valid(): boolean };
type Task = { cancel(): void };
type Location = { readonly position: Vector3; readonly dimension: Dimension };
type Definition = { states?: import("./block.mts").BlockStates; container?: { screen?: ContainerScreen }; data?: ScriptData; render?(self: { data: ScriptData }): BlockView };
type Use = ItemUseEvent & { hand?: ItemHand; token?: string };

export function createScriptRuntime(
  invoke: (op: string, args: Record<string, unknown>) => unknown,
  entity: (identity: { id: string; typeId: string; name?: string }) => Entity,
  itemStore: (args: Record<string, unknown>) => DataStore,
) {
  let clock: Pick<typeof system, "runInterval" | "clearRun">,
    spawn: typeof world.spawnParticle,
    items: ItemAPI;
  const tasks = new Map<string, Map<string, Task>>();
  // Only blocks with a transition in flight retain a composition or a timer.
  const transitions = new Map<string, { composition: Composition; tick: number; timer: number }>();
  function stopTransition(key: string) {
    const entry = transitions.get(key);
    if (!entry) return;
    clock.clearRun(entry.timer);
    transitions.delete(key);
  }
  function cancelOwner(key: string) {
    stopTransition(key);
    for (const task of [...(tasks.get(key)?.values() ?? [])]) task.cancel();
  }
  const canceled = Symbol("action canceled");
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

  function host<T extends object>(self: T, owner: Owner) {
    function start(body: (self: T) => ScriptResult, explicit = false, {channel = "main", interrupt = false}: ScriptActionOptions = {}) {
      if (typeof channel !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(channel))
        throw Error("Invalid script action channel: " + channel);
      const previous = active(channel);
      if (previous && !interrupt) return false;
      previous?.cancel();
      const register = (task: Task) => {
        let channels = tasks.get(owner.key);
        if (!channels) tasks.set(owner.key, channels = new Map());
        channels.set(channel, task);
      };
      const waits = new Set<() => void>();
      let closed = false;
      const task = {
        cancel() {
          closed = true;
          const channels = tasks.get(owner.key);
          if (channels?.get(channel) === task) {
            channels.delete(channel);
            if (!channels.size) tasks.delete(owner.key);
          }
          for (const stop of waits) stop();
        },
      };
      if (explicit) register(task);
      function waitTicks(ticks: number) {
        if (!Number.isSafeInteger(ticks) || ticks < 1)
          throw RangeError("Expected a positive tick count");
        if (active(channel) !== task) return Promise.reject(canceled);
        return new Promise<void>((resolve, reject) => {
          const timer = clock.runInterval(() => {
            try {
              if (!owner.valid()) return task.cancel();
            } catch {
              return task.cancel();
            }
            if (--ticks === 0) {
              clear();
              resolve();
            }
          }, 1);
          function clear() {
            clock.clearRun(timer);
            waits.delete(stop);
          }
          function stop() {
            clear();
            reject(canceled);
          }
          waits.add(stop);
        });
      }
      const context = Object.create(self, {
        waitTicks: {
          value(ticks: number) {
            if (!closed && !explicit && !active(channel)) register(task);
            return waitTicks(ticks);
          },
        },
      });
      try {
        const result = body(context);
        if (result && typeof result.then === "function") {
          if (!closed && !active(channel)) register(task);
          Promise.resolve(result).then(task.cancel, (error) => {
            task.cancel();
            if (error !== canceled) throw error;
          });
        } else task.cancel();
      } catch (error) {
        task.cancel();
        throw error;
      }
      return true;
    }
    function active(channel: string) {return tasks.get(owner.key)?.get(channel);}
    Object.defineProperties(self, {
      busy: { get: () => tasks.has(owner.key) },
      isBusy: { value: (channel = "main") => active(channel) !== undefined },
      run: { value: (body: (self: T) => ScriptResult, options?: ScriptActionOptions) => start(body, true, options) },
      cancelAction: { value: (channel = "main") => active(channel)?.cancel() },
      cancelActions: { value: () => cancelOwner(owner.key) },
    });
    return start;
  }

  function actor(self: Entity) {
    locate(self);
    host(self, { key: "entity/" + self.id, valid: () => self.isAlive });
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
        if (def.states) {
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
          Object.defineProperty(self, "state", { value: Object.preventExtensions(state) });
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
          const view = def.render!({ data });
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
        const owner = ["block", dimension.id, position.x, position.y, position.z, typeId].join("/");
        const start = host(self, {
          key: owner,
          valid: () => current()?.typeId === typeId,
        });
        if (key === "onPlace") {
          cancelOwner(owner);
          refresh();
        }
        const arg =
          key === "onInteract"
            ? player(event.player!)
            : key === "onPlace"
              ? event.previousTypeId
              : event;
        start((context) => fn(context, arg));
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
        const start = host(self, {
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
      for (const key of [...tasks.keys()]) cancelOwner(key);
    },
  };
}
