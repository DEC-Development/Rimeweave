import { VoxelWorld } from "./world.mts";
import type { Action, Program } from "../sdk/index.mts";
import type { EntityStateMachine, EntityEvent } from "../sdk/entity-plan.mts";

export * from "./world.mts";
export * from "./animation.mts";
export type * from "./geometry.mts";
export * from "./motion.mts";
export interface Position {
  x: number;
  y: number;
  z: number;
}
/** Stable map interchange format. Y points up; spawn is the player's feet. */
export interface WorldMap {
  version: 1;
  spawn: Position;
  camera?: Position;
  blocks: import("./world.mts").VoxelBlock[];
}
export function readWorldMap(input: unknown): WorldMap {
  const value = input as WorldMap;
  const valid = (p: Position) => p && [p.x, p.y, p.z].every(Number.isFinite);
  if (
    value?.version !== 1 ||
    !Array.isArray(value.blocks) ||
    !valid(value.spawn) ||
    (value.camera !== undefined && !valid(value.camera))
  )
    throw Error("Invalid simulator map");
  return {
    version: 1,
    spawn: { ...value.spawn },
    camera: value.camera && { ...value.camera },
    blocks: new VoxelWorld(value.blocks).snapshot(),
  };
}
export type CollisionBox = {
  from: readonly [number, number, number];
  to: readonly [number, number, number];
};
export interface ActorDefinition {
  id: string;
  health?: number;
  power?: number;
  movement?: number;
  range?: number;
  flying?: boolean;
  goals?: readonly string[];
  states?: EntityStateMachine;
  events?: Record<string, EntityEvent>;
  triggers?: { hurt?: string; interact?: string };
}
export interface Actor extends Position {
  uid: number;
  type: string;
  health: number;
  state: string;
  age: number;
  yaw: number;
  cooldown: number;
}
export interface Controls {
  x?: number;
  z?: number;
  jump?: boolean;
  sprint?: boolean;
  sneak?: boolean;
  /** Optional automatic step up in blocks, capped at the player's 0.6 block stride. */
  stepHeight?: number;
}
export interface SimulationEvent {
  tick: number;
  type: string;
  message: string;
  actor?: number;
}
export interface SimulationOptions {
  world?: VoxelWorld;
  solid?: (id: string) => boolean | CollisionBox;
  definitions?: readonly ActorDefinition[];
  rules?: Program;
  spawn?: Position;
}
function playerAt(pos: Position) {
  return {
    ...pos,
    health: 20,
    vertical: 0,
    yaw: 0,
    grounded: false,
    inventory: {} as Record<string, number>,
    tags: [] as string[],
  };
}
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);
const entry = <T,>(record: Record<string, T> | undefined, key: string) =>
  record && Object.hasOwn(record, key) ? record[key] : undefined;

/** Fixed-step, deterministic sandbox. No renderer, timers, filesystem or execution of gameplay callbacks. */
export class Simulation {
  world: VoxelWorld;
  tick = 0;
  player: ReturnType<typeof playerAt>;
  actors: Actor[] = [];
  readonly definitions = new Map<string, ActorDefinition>();
  private next = 1;
  private rules?: Program;
  private solid?: (id: string) => boolean | CollisionBox;
  private listeners = new Set<(event: SimulationEvent) => void>();
  private initial: SimulationSnapshot;
  constructor(options: SimulationOptions = {}) {
    this.world = options.world ?? new VoxelWorld();
    this.player = playerAt(options.spawn ?? { x: 0, y: 0, z: 0 });
    this.rules = options.rules;
    this.solid = options.solid;
    for (const d of options.definitions ?? []) {
      if (this.definitions.has(d.id)) throw Error("Duplicate actor " + d.id);
      this.definitions.set(d.id, d);
    }
    this.initial = this.snapshot();
  }
  subscribe(listener: (e: SimulationEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit(type: string, message: string, actor?: number) {
    for (const fn of this.listeners) fn({ tick: this.tick, type, message, actor });
  }
  spawn(type: string, pos: Position) {
    const d = this.definitions.get(type);
    if (!d) throw Error("Unknown actor " + type);
    const a: Actor = {
      ...pos,
      uid: this.next++,
      type,
      health: d.health ?? 20,
      state: d.states?.initial ?? "idle",
      age: 0,
      yaw: 0,
      cooldown: 0,
    };
    this.actors.push(a);
    this.emit("spawn", type, a.uid);
    return a;
  }
  transition(a: Actor, state: string) {
    if (!entry(this.definitions.get(a.type)?.states?.states, state) || !a.health) return false;
    a.state = state;
    a.age = 0;
    this.emit("state", state, a.uid);
    return true;
  }
  trigger(a: Actor, event: string) {
    const edge = entry(this.definitions.get(a.type)?.events, event);
    if (!a.health || !edge || (edge.from && !edge.from.includes(a.state))) return false;
    this.emit("event", event, a.uid);
    return edge.to ? this.transition(a, edge.to) : true;
  }
  interact(a: Actor, kind: "hurt" | "interact" = "interact", damage = 3) {
    if (
      !a.health ||
      !this.player.health ||
      Math.hypot(distance(a, this.player), a.y - this.player.y) > 4.5
    )
      return false;
    if (kind === "hurt") {
      if (!Number.isFinite(damage) || damage < 0) throw Error("Invalid damage");
      a.health = Math.max(0, a.health - damage);
    }
    this.emit(kind, a.type, a.uid);
    if (a.health === 0) this.emit("death", a.type, a.uid);
    const event = this.definitions.get(a.type)?.triggers?.[kind];
    if (event) this.trigger(a, event);
    return true;
  }
  block(pos: Position, id: string) {
    if (Math.hypot(pos.x - this.player.x, pos.y - this.player.y, pos.z - this.player.z) > 5)
      return false;
    if (
      id !== "minecraft:air" &&
      Math.abs(this.player.x - (pos.x + 0.5)) < 0.78 &&
      Math.abs(this.player.z - (pos.z + 0.5)) < 0.78 &&
      pos.y + 1 > this.player.y &&
      pos.y < this.player.y + 1.8
    )
      return false;
    this.world.setBlock(pos.x, pos.y, pos.z, id);
    this.emit("block", id);
    return true;
  }
  use(item: string) {
    this.emit("use", item);
    for (const rule of this.rules?.rules ?? [])
      if (rule.event === "useOnBlock" && rule.item === item) this.actions(rule.actions);
  }
  private actions(actions: Action[]) {
    const p = this.player;
    for (const a of actions) {
      switch (a.op) {
        case "message":
          this.emit("message", a.text);
          break;
        case "give":
          p.inventory[a.item] = (entry(p.inventory, a.item) ?? 0) + a.count;
          this.emit("give", a.item + " × " + a.count);
          break;
        case "tag":
          p.tags = p.tags.filter((t) => t !== a.name);
          if (a.enabled) p.tags.push(a.name);
          break;
        case "if":
          if (p.tags.includes(a.name) === a.present) this.actions(a.actions);
          break;
        default:
          this.emit("unsupported", a.op);
      }
    }
  }
  private clear(
    x: number,
    y: number,
    z: number,
    height: number,
    contact?: (bottom: number, top: number) => void,
  ) {
    const min = { x: x - 0.28, y: y + 0.0001, z: z - 0.28 },
      max = { x: x + 0.28, y: y + height - 0.0001, z: z + 0.28 };
    return !this.world.collides(min, max, (b) => {
      const shape = this.solid?.(b.id) ?? true;
      if (!shape) return false;
      if (
        shape !== true &&
        !(["x", "y", "z"] as const).every(
          (k, i) => min[k] < b[k] + shape.to[i] / 16 && max[k] > b[k] + shape.from[i] / 16,
        )
      )
        return false;
      if (!contact) return true;
      contact(
        b.y + (shape === true ? 0 : shape.from[1] / 16),
        b.y + (shape === true ? 1 : shape.to[1] / 16),
      );
      return false;
    });
  }
  private advance(input: Controls) {
    const p = this.player;
    let x = input.x ?? 0,
      z = input.z ?? 0;
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw Error("Invalid input");
    const speed =
      (input.sneak ? 0.065 : input.sprint ? 0.28 : 0.215) / Math.max(1, Math.hypot(x, z));
    x *= speed;
    z *= speed;
    if (x || z) p.yaw = Math.atan2(x, z);
    const supported = !this.clear(p.x, p.y - 0.02, p.z, 1.8);
    const edge = input.sneak && supported;
    const ceiling = p.y + (supported && !input.jump ? Math.min(0.6, input.stepHeight ?? 0) : 0);
    const canMove = (x: number, z: number) => {
      if (this.clear(x, p.y, z, 1.8)) return !edge || !this.clear(x, p.y - 0.6, z, 0.6);
      if (!(ceiling > p.y)) return false;
      let top = p.y;
      this.clear(x, p.y, z, 1.8, (_, y) => {
        top = Math.max(top, y);
      });
      if (
        top > ceiling ||
        !this.clear(p.x, p.y, p.z, 1.8 + top - p.y) ||
        !this.clear(x, top, z, 1.8)
      )
        return false;
      p.y = top;
      p.vertical = 0;
      return true;
    };
    if (x && canMove(p.x + x, p.z)) p.x += x;
    if (z && canMove(p.x, p.z + z)) p.z += z;
    p.grounded = !this.clear(p.x, p.y - 0.02, p.z, 1.8);
    if (input.jump && p.grounded) {
      p.vertical = 0.42;
      p.grounded = false;
    }
    const vy = p.vertical;
    if (p.grounded && vy === 0) p.vertical = 0;
    else if (this.clear(p.x, p.y + vy, p.z, 1.8)) {
      p.y += vy;
      p.vertical = Math.max(-0.8, (vy - 0.08) * 0.98);
    } else {
      // Keep the exact surface. Decimal rounding embeds feet in e.g. a 7/16 slab.
      let y = p.y + vy;
      this.clear(p.x, y, p.z, 1.8, (bottom, top) => {
        y = vy < 0 ? Math.max(y, top) : Math.min(y, bottom - 1.8);
      });
      if (this.clear(p.x, y, p.z, 1.8)) p.y = y;
      p.grounded = vy < 0;
      p.vertical = 0;
    }
    for (const a of this.actors) {
      if (!a.health) continue;
      const d = this.definitions.get(a.type)!;
      const states = d.states?.states;
      let state = entry(states, a.state);
      ++a.age;
      if (state?.after && a.age === state.after.ticks) {
        this.trigger(a, state.after.event);
        state = entry(states, a.state);
      }
      const goals = state?.behaviors?.map((b) => b.kind) ?? d.goals ?? [];
      const dist = distance(a, p);
      const near = dist <= (d.range ?? 12);
      const attacks = goals.includes("meleeAttack") || goals.includes("rangedAttack");
      const flee =
        goals.includes("avoid") || (goals.includes("panic") && a.health < (d.health ?? 20));
      const reach = goals.includes("rangedAttack") ? 8 : 1.6;
      const chase = near && (attacks || goals.includes("moveTowardsTarget") || flee);
      if (chase || (goals.includes("lookAtPlayer") && near))
        a.yaw = Math.atan2(p.x - a.x, p.z - a.z) + (flee ? Math.PI : 0);
      else if (goals.includes("wander")) a.yaw = this.tick * 0.035 + a.uid;
      if (chase ? dist > reach || flee : goals.includes("wander")) {
        const v = Math.min(0.38, (state?.movement ?? d.movement ?? 0.22) * 0.45);
        const u = a.x + v * Math.sin(a.yaw),
          w = a.z + v * Math.cos(a.yaw);
        if (this.clear(u, a.y, w, 1) && (d.flying || !this.clear(u, a.y - 0.1, w, 1))) {
          a.x = u;
          a.z = w;
        }
      }
      if (a.cooldown > 0) a.cooldown--;
      if (
        attacks &&
        !flee &&
        near &&
        Math.hypot(dist, p.y - a.y) <= reach &&
        !a.cooldown &&
        p.health
      ) {
        p.health = Math.max(0, p.health - (d.power ?? 2));
        a.cooldown = 20;
        this.emit("attack", String(d.power ?? 2), a.uid);
      }
    }
  }
  step(ticks = 1, input: Controls = {}) {
    if (!Number.isSafeInteger(ticks) || ticks < 0) throw Error("Expected non-negative whole ticks");
    for (let i = 0; i < ticks; i++) {
      this.tick++;
      for (const rule of this.rules?.rules ?? []) {
        if (
          (rule.event === "first" && this.tick === 1) ||
          (rule.event === "interval" && this.tick % rule.ticks === 0)
        )
          this.actions(rule.actions);
      }
      if (this.player.health) this.advance(input);
    }
  }
  snapshot(): SimulationSnapshot {
    return structuredClone({
      version: 1,
      tick: this.tick,
      next: this.next,
      player: this.player,
      actors: this.actors,
      blocks: this.world.snapshot(),
    });
  }
  restore(value: SimulationSnapshot) {
    if (value.version !== 1 || value.actors.some((a) => !this.definitions.has(a.type)))
      throw Error("Incompatible simulation snapshot");
    const s = structuredClone(value);
    this.world.load(s.blocks);
    this.tick = s.tick;
    this.next = s.next;
    this.player = s.player;
    this.actors = s.actors;
    this.emit("restore", String(s.tick));
  }
  reset() {
    this.restore(this.initial);
  }
}
export interface SimulationSnapshot {
  version: 1;
  tick: number;
  next: number;
  player: ReturnType<typeof playerAt>;
  actors: Actor[];
  blocks: (Position & { id: string })[];
}
