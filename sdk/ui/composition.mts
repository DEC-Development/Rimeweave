import { Animated } from "./screen.mts";
import type { UiAnimation } from "./animation.mts";
import type { HudNode } from "./index.mts";

interface Scope {
  slots: unknown[];
  index: number;
  children: Map<string, Scope>;
  visited: Set<string>;
}
function scope(): Scope {
  return { slots: [], index: 0, children: new Map(), visited: new Set() };
}

let current: { scope: Scope; time: number; running: boolean; animated: boolean } | undefined;
function context() {
  if (!current) throw Error("UI state can only be read while rendering a component");
  return current;
}

function enter<T>(group: Scope, render: () => T): T {
  const frame = context(),
    parent = frame.scope;
  frame.scope = group;
  group.index = 0;
  group.visited.clear();
  try {
    const value = render();
    group.slots.length = group.index;
    for (const id of group.children.keys()) if (!group.visited.has(id)) group.children.delete(id);
    return value;
  } finally {
    frame.scope = parent;
  }
}

/** Owned by one mounted HUD. No remembered state is shared between players. */
export class Composition {
  private root = scope();
  running = false;
  animated = false;
  render<T>(time: number, body: () => T): T {
    const parent = current;
    const frame = { scope: this.root, time, running: false, animated: false };
    current = frame;
    try {
      const result = enter(this.root, body);
      this.running = frame.running;
      this.animated = frame.animated;
      return result;
    } finally {
      current = parent;
    }
  }
}

/** Give a repeated or optional subtree a stable identity. */
export function key<T>(id: string | number, body: () => T): T {
  const group = context().scope;
  const name = typeof id + ":" + id;
  if (group.visited.has(name)) throw Error("Duplicate UI key: " + id);
  group.visited.add(name);
  if (!group.children.has(name)) group.children.set(name, scope());
  return enter(group.children.get(name)!, body);
}

export function remember<T>(create: () => T): T {
  const group = context().scope;
  const i = group.index++;
  if (i === group.slots.length) group.slots.push(create());
  return group.slots[i] as T;
}

/** Give a function its own positional state, even when used more than once. */
export function component<A extends unknown[]>(render: (...args: A) => HudNode) {
  const identity = render.toString();
  return (...args: A): HudNode => {
    // Static declarations and independently bundled rules can render a single snapshot.
    if (!current) return new Composition().render(0, () => render(...args));
    const slot = remember(() => ({ identity, group: scope() }));
    if (slot.identity !== identity) {
      slot.identity = identity;
      slot.group = scope();
    }
    return enter(slot.group, () => render(...args));
  };
}

export function onChange<T>(value: T, effect: (next: T, previous: T) => void) {
  const last = remember(() => ({ value }));
  if (Object.is(value, last.value)) return;
  const previous = last.value;
  last.value = value;
  effect(value, previous);
}

export type Easing =
  "linear" | "easeIn" | "easeOut" | "easeInOut" | "outCirc" | ((progress: number) => number);
export interface Tween {
  readonly duration: number;
  readonly easing: Easing;
}
function time(ticks: number) {
  if (!Number.isFinite(ticks) || ticks < 0)
    throw Error("Expected a non-negative animation duration");
  return ticks;
}
export function tween(ticks: number, easing: Easing = "linear"): Tween {
  return { duration: time(ticks), easing };
}
function ease(t: number, easing: Easing) {
  if (typeof easing === "function") return easing(t);
  switch (easing) {
    case "linear":
      return t;
    case "easeIn":
      return t * t;
    case "easeOut":
      return t * (2 - t);
    case "easeInOut":
      return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
    case "outCirc":
      return Math.sqrt(t * (2 - t));
    default:
      throw Error("Unknown easing: " + easing);
  }
}
function finite(n: number) {
  if (!Number.isFinite(n)) throw Error("Expected a finite animation value");
  return n;
}

class Animation {
  private frames: { start: number; spec: Tween; target: number }[] = [];
  private initial: number;
  constructor(initial: number) {
    this.initial = initial;
  }
  get value() {
    const frame = context();
    let from = this.initial;
    for (const { start, spec, target } of this.frames) {
      if (frame.time < start + spec.duration) {
        frame.running = true;
        if (frame.time <= start) return from;
        return finite(
          from + (target - from) * ease((frame.time - start) / spec.duration, spec.easing),
        );
      }
      from = target;
    }
    return from;
  }
  snapTo(value: number) {
    this.initial = finite(value);
    this.frames = [];
    return this;
  }
  /** Interrupt at the current visible value, including midway through a previous tween. */
  animateTo(value: number, spec: Tween) {
    return this.snapTo(this.value).thenTo(value, spec);
  }
  thenTo(value: number, spec: Tween) {
    const last = this.frames[this.frames.length - 1];
    const start = last ? last.start + last.spec.duration : context().time;
    this.frames.push({ start, target: finite(value), spec: tween(spec.duration, spec.easing) });
    return this;
  }
  wait(ticks: number) {
    return this.thenTo(this.frames[this.frames.length - 1]?.target ?? this.initial, tween(ticks));
  }
}

export function rememberAnimation(initial: number) {
  context().animated = true;
  return remember(() => new Animation(finite(initial)));
}

export interface Transition {
  readonly duration: number;
  readonly easing?: Easing;
  readonly delay?: number | ((previous: number, next: number) => number);
}

/** Nodes play locally on mount. Numbers retarget from the current sample on state changes. */
export function animate(child: HudNode, motion: UiAnimation): HudNode;
export function animate(target: number, motion: Transition): number;
export function animate(target: number | HudNode, motion: Transition | UiAnimation) {
  if (typeof target !== "number") return Animated(target, motion as UiAnimation);
  const spec = tween(motion.duration, motion.easing);
  const delay = "delay" in motion ? motion.delay : 0;
  const track = rememberAnimation(target);
  onChange(target, (next, previous) => {
    const wait = typeof delay === "function" ? delay(previous, next) : delay;
    if (wait) track.snapTo(track.value).wait(wait).thenTo(next, spec);
    else track.animateTo(next, spec);
  });
  return track.value;
}

export function animateAsState(target: number, spec: Tween = tween(6, "easeOut")) {
  return animate(target, spec);
}

export type ClipEdge = "left" | "right" | "top" | "bottom";
export interface ClipRegion {
  readonly from: ClipEdge;
  readonly fraction: number;
}
const unit = (value: number) => Math.min(1, Math.max(0, finite(value)));

export function Opacity(alpha: number, child: HudNode): HudNode {
  return { ...child, opacity: unit(alpha) * (child.opacity ?? 1) };
}

/** Reveal an image or color without resizing its contents or its layout slot. */
export function Clip(fraction: number, child: HudNode, from: ClipEdge = "left"): HudNode {
  if (child.kind !== "image" && child.kind !== "rect") throw Error("Clip needs an Image or Rect");
  if (child.clip) throw Error("A layer can only have one clip");
  return { ...child, clip: { from, fraction: unit(fraction) } };
}
