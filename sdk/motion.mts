import { walker, bindChain } from "./footing.mts";
import { bindTrail, createMotionTrail } from "./motion-trail.mts";
import { chain, solveChain } from "./kinematics.mts";
import type { AnimationController, AnimationEffect, AnimationState, AnimationPredicate, VisualNumber } from "./entity-visuals.mts";

/** Angles are degrees, distances are model pixels, and scale is relative to the rest pose. */
export type MotionVector = readonly [VisualNumber, VisualNumber, VisualNumber];

export interface MotionKey {
  readonly tick: number;
  readonly value: MotionVector;
  /** The value immediately before the key, when the pose jumps at this time. */
  readonly before?: MotionVector;
  readonly interpolation: "linear" | "smooth" | "step";
}

export interface BoneMotion {
  readonly worldYaw?: boolean;
  readonly trail?: boolean;
  readonly bone: string;
  readonly property: "rotation" | "position" | "scale";
  readonly keys: readonly MotionKey[];
}

export interface MotionCue {
  readonly tick: number;
  readonly effect: AnimationEffect;
}

/** Target offset from the upper pivot in the parent frame, measured in model pixels. */
export interface IKTarget {
  readonly down: VisualNumber;
  readonly forward: VisualNumber;
  readonly bend?: "forward" | "backward";
  readonly weight?: VisualNumber;
  /** Counter-rotate the tip to keep its original orientation. */
  readonly keepLevel?: boolean;
}

export interface IKChain extends IKTarget {
  readonly upper: string;
  readonly lower: string;
  readonly tip: string;
}

export interface MotionClip {
  readonly chains?: readonly IKChain[];
  readonly drivenChains?: readonly (readonly string[])[];
  readonly duration: number;
  readonly repeat: "once" | "loop" | "hold";
  readonly tracks: readonly BoneMotion[];
  readonly cues: readonly MotionCue[];
}

function track(
  property: BoneMotion["property"],
  bone: string,
  ...values: MotionVector | readonly MotionKey[]
): BoneMotion {
  const keys =
    typeof values[0] === "object"
      ? (values as readonly MotionKey[])
      : [{ tick: 0, value: values as MotionVector, interpolation: "linear" as const }];
  return { bone, property, keys };
}

function rotation(bone: string, x: VisualNumber, y: VisualNumber, z: VisualNumber): BoneMotion;
function rotation(bone: string, ...keys: MotionKey[]): BoneMotion;
function rotation(bone: string, ...values: MotionVector | MotionKey[]) {
  return track("rotation", bone, ...values);
}

function translate(bone: string, x: VisualNumber, y: VisualNumber, z: VisualNumber): BoneMotion;
function translate(bone: string, ...keys: MotionKey[]): BoneMotion;
function translate(bone: string, ...values: MotionVector | MotionKey[]) {
  return track("position", bone, ...values);
}

function scale(bone: string, x: VisualNumber, y: VisualNumber, z: VisualNumber): BoneMotion;
function scale(bone: string, ...keys: MotionKey[]): BoneMotion;
function scale(bone: string, ...values: MotionVector | MotionKey[]) {
  return track("scale", bone, ...values);
}

function key(
  tick: number,
  x: VisualNumber,
  y: VisualNumber,
  z: VisualNumber,
  interpolation: MotionKey["interpolation"] = "linear",
): MotionKey {
  return { tick, value: [x, y, z], interpolation };
}

/** Describe motion in terms of bones and time, using ordinary numeric TypeScript expressions. */
export const motion = {
  trail: createMotionTrail,
  /** Bake adjacent chords between past blade positions. The strips share the
   * weapon's parent and pivot, point down -Z and have a shared tangential width. */
  ribbon(track: BoneMotion, options: {
    strips: readonly string[];
    /** Rest width in model pixels, before applying animated scale. */
    stripWidth?: number;
    axis: "x" | "y";
    radius: number;
    start: number;
    end: number;
    lifetime: number;
  }): BoneMotion[] {
    const { strips, radius, start, end, lifetime, axis, stripWidth = 1 } = options;
    const index = axis === "x" ? 0 : 1;
    if (track.property !== "rotation" || !strips.length || new Set(strips).size !== strips.length ||
        strips.includes(track.bone) || stripWidth <= 0 || ![radius, start, end, lifetime, stripWidth].every(Number.isFinite) ||
        radius <= 0 || start < 0 || end <= start || lifetime <= 0)
      throw RangeError("Invalid ribbon timing, radius or bones");
    const keys = track.keys;
    if (!keys.length || keys[0].tick > start || keys[keys.length - 1].tick < end ||
        keys.some((k, i) => k.interpolation !== "linear" || k.before ||
          (i && k.tick <= keys[i-1].tick) || k.value.some((v, j) => !Number.isFinite(v) || (j !== index && v !== 0))))
      throw Error("Ribbon requires a linear, single-axis numeric weapon track");
    function angle(tick: number) {
      const t = Math.min(end, Math.max(start, tick));
      const i = keys.findIndex(k => k.tick >= t);
      const a = keys[Math.max(0, i - 1)], b = keys[i];
      const u = i ? (t - a.tick) / (b.tick - a.tick) : 0;
      return Number(a.value[index]) * (1 - u) + Number(b.value[index]) * u;
    }
    const step = lifetime / strips.length;
    const knots = [start, ...keys.map(k => k.tick).filter(t => t > start && t < end), end];
    return strips.flatMap((bone, i) => {
      const delay = step * i;
      const times = [...new Set([0, ...knots.flatMap(t => [t + delay, t + delay + step])])].sort((a,b) => a-b);
      const turns: MotionKey[] = [], widths: MotionKey[] = [];
      for (const t of times) {
        const head = angle(t - delay), tail = angle(t - delay - step);
        const mid = (head + tail) / 2;
        const half = Math.abs(head - tail) * Math.PI / 360;
        if (half >= Math.PI / 2) throw RangeError("Add more strips to the ribbon");
        const width = 2 * radius * Math.sin(half) / stripWidth;
        turns.push(key(t, index === 0 ? mid : 0, index === 1 ? mid : 0, 0));
        widths.push(key(t, index === 1 ? width : 1, index === 0 ? width : 1, Math.cos(half)));
      }
      return [rotation(bone, ...turns), scale(bone, ...widths)];
    });
  },
  /** Nested +Z bones use pitch and turn only, leaving roll free. */
  trailRig(...bones: Parameters<typeof chain>) {
    const spine = chain(...bones);
    return {
      ...spine,
      bind(entity: Parameters<typeof bindTrail>[1], length: number | readonly number[], tolerance?: number) {
        return bindTrail(spine, entity, length, tolerance);
      },
      properties: spine.channels.flatMap(([x, y]) => [x, y]),
      tracks: bones.map((bone, i) => ({
        ...rotation(bone, spine.channels[i][0], spine.channels[i][1], 0),
        trail: true,
      })),
    };
  },
  chain, solveChain, bindChain, walker,
  controller<const Name extends string>(initial: NoInfer<Name>, states: Record<Name, Omit<AnimationState,"transitions"> & {
    readonly transitions?: readonly { readonly to: NoInfer<Name>; readonly when: AnimationPredicate }[];
  }>): AnimationController {
    return { initial, states };
  },
  /** Swing a weapon and unfold a trailing child mesh around its pivot during the cut.
   * The mesh inherits the weapon transform. Times are ticks, angles are degrees. */
  sweep(weapon: string, options: {
    trail: string;
    /** Local width to unfold. Keep the blade radius fixed for tip-bound arcs. */
    widthAxis?: "x" | "y" | "z";
    /** Rotate the trail plane around the blade's local Z axis for a backhand or vertical cut. */
    roll?: number;
    axis: "x" | "y" | "z";
    from: number;
    to: number;
    windup: number;
    strike: number;
    recovery: number;
  }): readonly BoneMotion[] {
    const {trail, axis, from, to, windup, strike, recovery} = options;
    if (!Number.isFinite(options.roll??0) || !weapon || !trail || weapon === trail || !Number.isFinite(from) || !Number.isFinite(to) ||
        ![windup,strike,recovery].every(n=>Number.isInteger(n)&&n>0) || strike < 2)
      throw RangeError("Expected distinct weapon and trail bones, finite angles and positive sweep timing");
    const end = windup + strike;
    const turn = (tick:number, angle:number) =>
      key(tick,axis==="x"?angle:0,axis==="y"?angle:0,axis==="z"?angle:0);
    const extent = (tick: number, amount: number) => {
      const width = options.widthAxis;
      if (!width) return key(tick, amount, amount, amount);
      return key(tick, width === "x" ? amount : 1, width === "y" ? amount : 1, width === "z" ? amount : 1);
    };
    return [
      rotation(weapon,turn(0,0),turn(windup,from),turn(end,to),turn(end+recovery,0)),
      scale(trail,extent(0,0),extent(windup,0),extent(windup+1,1),extent(end,1),extent(end+Math.min(4,recovery),0)),
      ...(options.roll ? [rotation(trail,0,0,options.roll)] : []),
    ];
  },
  rotate: rotation,
  /** Aim a forward-facing (-Z) mount using body yaw minus target bearing. */
  turret(bone: string, relativeYaw: VisualNumber): BoneMotion {
    return { ...rotation(bone, 0, relativeYaw, 0), worldYaw: true };
  },
  move: translate,
  scale,
  at(tick: number, x: VisualNumber, y: VisualNumber, z: VisualNumber) {
    return key(tick, x, y, z);
  },
  smooth(tick: number, x: VisualNumber, y: VisualNumber, z: VisualNumber) {
    return key(tick, x, y, z, "smooth");
  },
  step(tick: number, x: VisualNumber, y: VisualNumber, z: VisualNumber) {
    return key(tick, x, y, z, "step");
  },
  cut(tick: number, before: MotionVector, after: MotionVector, interpolation: "linear" | "smooth" = "linear"): MotionKey {
    return {tick,value:after,before,interpolation};
  },
  particleAt(tick: number, particle: `${string}:${string}`, locator?: string): MotionCue {
    return { tick, effect: { particle, locator } };
  },
  soundAt(tick: number, sound: string, locator?: string): MotionCue {
    return { tick, effect: { sound, locator } };
  },
  /** Solve a two-link limb whose rest pose points down (-Y), with forward along -Z. */
  ik(upper: string, lower: string, tip: string, target: IKTarget): IKChain {
    return { ...target, upper, lower, tip };
  },
  clip(duration: number, ...steps: (BoneMotion | MotionCue | IKChain)[]): MotionClip {
    const chains = steps.filter((step): step is IKChain => "upper" in step);
    return {
      duration,
      repeat: "once",
      ...(chains.length ? { chains } : {}),
      tracks: steps.filter((step): step is BoneMotion => "bone" in step),
      cues: steps.filter((step): step is MotionCue => "effect" in step),
    };
  },
  loop(clip: MotionClip): MotionClip {
    return { ...clip, repeat: "loop" };
  },
  hold(clip: MotionClip): MotionClip {
    return { ...clip, repeat: "hold" };
  },
};

/** A portable animation applied over the vanilla humanoid pose. */
export interface PlayerAnimation {
  readonly id: string;
  readonly clip: MotionClip;
}

export function definePlayerAnimation<const Id extends string>(
  id: Id,
  clip: MotionClip,
): PlayerAnimation & { readonly id: Id } {
  return { id, clip };
}
