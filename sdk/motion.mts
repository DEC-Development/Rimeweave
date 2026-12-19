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
  readonly bone: string;
  readonly property: "rotation" | "position" | "scale";
  readonly keys: readonly MotionKey[];
}

export interface MotionCue {
  readonly tick: number;
  readonly effect: AnimationEffect;
}

export interface MotionClip {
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
  controller<const Name extends string>(initial: NoInfer<Name>, states: Record<Name, Omit<AnimationState,"transitions"> & {
    readonly transitions?: readonly { readonly to: NoInfer<Name>; readonly when: AnimationPredicate }[];
  }>): AnimationController {
    return { initial, states };
  },
  rotate: rotation,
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
  clip(duration: number, ...steps: (BoneMotion | MotionCue)[]): MotionClip {
    return {
      duration,
      repeat: "once",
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
