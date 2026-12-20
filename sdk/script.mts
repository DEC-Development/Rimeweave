import type { DataStore, Dimension, EntityQuery, Vector3, WorldBlock } from "./game.mts";
import type { Entity, Player } from "./runtime.d.mts";
import type { ParticleId, ParticleVariables, ParticleEffect } from "./particles.mts";

export type ScriptData = Record<string, boolean | number | string>;
export type ScriptFields<D extends ScriptData> = {
  -readonly [K in keyof D]: D[K] extends boolean ? boolean : D[K] extends number ? number : string;
};
const names = {
  block: [
    "onInteract",
    "onPlace",
    "onTick",
    "onRandomTick",
    "onContainerChange",
    "beforeInteract",
    "beforeBreak",
    "afterBreak",
  ],
  item: [
    "onUse",
    "beforeUse",
    "beforeMine",
    "onUseComplete",
    "onConsume",
    "onEquip",
    "onUnequip",
    "onChargeStart",
    "onChargeRelease",
    "onUseOnBlock",
    "onHitEntity",
    "onMineBlock",
    "onDurabilityChange",
    "onBreak",
    "onRepair",
  ],
  projectile: ["onLaunch", "onHitEntity", "onHitBlock"],
};
export function scriptHooks(kind: keyof typeof names, input: object) {
  for (const name of ["events", "stateMachine", "triggers", "blockEntity"])
    if (name in input) throw Error("Unsupported " + kind + " property: " + name);
  if ("use" in input && input.use && typeof input.use === "object" && "cooldownTicks" in input.use)
    throw Error("Declare cooldown directly on the item");
  const result: Record<string, Function> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!/^(on|before|after)[A-Z]/.test(key)) continue;
    if (!names[kind].includes(key) || typeof value !== "function")
      throw Error("Invalid " + kind + " hook: " + key);
    result[key] = value;
  }
  return result;
}
export type ScriptResult = void | Promise<void>;
export interface ScriptActionOptions {
  channel?: string;
  interrupt?: boolean;
}
export interface ActionHost {
  /** Whether any script channel is running. */
  readonly busy: boolean;
  isBusy(channel?: string): boolean;
  /** Starts a script on an independent channel, defaulting to main. */
  run(task: (self: this & TickScope) => ScriptResult, options?: ScriptActionOptions): boolean;
  cancelAction(channel?: string): void;
  cancelActions(): void;
}
export interface TickScope {
  /** Suspends the current script until the requested game tick. */
  waitTicks(ticks: number): Promise<void>;
}
export interface ScriptLocation {
  readonly position: Vector3;
  readonly dimension: Dimension;
  nearbyEntities(radius: number, query?: Omit<EntityQuery, "location" | "radius">): Entity[];
  emit(effect: ParticleId | ParticleEffect<ParticleId, ParticleVariables>): void;
  playSound(sound: import("./game.mts").Sound, options?: import("./game.mts").SoundOptions): void;
}
export type ScriptHit = ScriptLocation & { distance: number } & (
    { entity: Entity; block?: never } | { block: WorldBlock; entity?: never }
  );
export interface ScriptActor extends ActionHost, ScriptLocation {
  raycast(distance: number): ScriptHit | undefined;
}
export type ScriptPlayer = Player & ScriptActor;
export type ScriptEntity = Entity & ScriptActor;
export type ScriptAction<T extends ActionHost = ActionHost & ScriptLocation> = (
  self: T & TickScope,
) => ScriptResult;
export function action<T extends ActionHost = ActionHost & ScriptLocation>(
  body: ScriptAction<T>,
): ScriptAction<T> {
  return body;
}

export function fields<D extends ScriptData>(
  defaults: D,
  store: () => DataStore,
  changed?: (field: string, previous: ScriptData[string]) => void,
): D {
  const data = {} as D;
  for (const [key, initial] of Object.entries(defaults)) {
    Object.defineProperty(data, key, {
      enumerable: true,
      get() {
        return store().get(key) ?? initial;
      },
      set(value: unknown) {
        if (
          typeof value !== typeof initial ||
          (typeof value === "number" && !Number.isFinite(value))
        )
          throw Error("Invalid data field: " + key);
        const target = store();
        const previous = target.get(key) ?? initial;
        if (previous === value) return;
        target.set(key, value as D[string]);
        changed?.(key, previous as ScriptData[string]);
      },
    });
  }
  return Object.seal(data);
}
