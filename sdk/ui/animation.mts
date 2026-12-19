/** A declarative, client-side UI animation. Times are in game ticks. */
export interface UiAnimation {
  readonly duration: number;
  readonly easing?: "linear" | "easeIn" | "easeOut" | "easeInOut";
  readonly opacity?: readonly [number, number];
  readonly offset?: readonly [readonly [number, number], readonly [number, number]];
  readonly repeat?: "once" | "loop";
}

export interface UiAnimationFrame {
  readonly opacity: number;
  readonly offset: readonly [number, number];
}

export type AnimationTrack =
  | { readonly kind: "opacity"; readonly values: readonly [number, number] }
  | {
      readonly kind: "offset";
      readonly values: readonly [readonly [number, number], readonly [number, number]];
    }
  | { readonly kind: "easing"; readonly value: NonNullable<UiAnimation["easing"]> }
  | { readonly kind: "repeat" };

export function Fade(from: number, to: number): AnimationTrack {
  return { kind: "opacity", values: [from, to] };
}
export function FadeIn(): AnimationTrack {
  return Fade(0, 1);
}
export function FadeOut(): AnimationTrack {
  return Fade(1, 0);
}
export function Slide(fromX: number, fromY: number, toX: number, toY: number): AnimationTrack {
  return {
    kind: "offset",
    values: [
      [fromX, fromY],
      [toX, toY],
    ],
  };
}
export function SlideIn(x: number, y: number): AnimationTrack {
  return Slide(x, y, 0, 0);
}
export function SlideOut(x: number, y: number): AnimationTrack {
  return Slide(0, 0, x, y);
}
export function EaseIn(): AnimationTrack {
  return { kind: "easing", value: "easeIn" };
}
export function EaseOut(): AnimationTrack {
  return { kind: "easing", value: "easeOut" };
}
export function EaseInOut(): AnimationTrack {
  return { kind: "easing", value: "easeInOut" };
}
export function Loop(): AnimationTrack {
  return { kind: "repeat" };
}

/** Compose concurrent animation tracks with one logical duration. */
export function Animate(duration: number, ...tracks: AnimationTrack[]): UiAnimation {
  const result: {
    duration: number;
    opacity?: UiAnimation["opacity"];
    offset?: UiAnimation["offset"];
    easing?: UiAnimation["easing"];
    repeat?: UiAnimation["repeat"];
  } = { duration };
  const seen = new Set<AnimationTrack["kind"]>();
  for (const track of tracks) {
    if (seen.has(track.kind)) throw Error("Duplicate UI animation track: " + track.kind);
    seen.add(track.kind);
    switch (track.kind) {
      case "opacity":
        result.opacity = track.values;
        break;
      case "offset":
        result.offset = track.values;
        break;
      case "easing":
        result.easing = track.value;
        break;
      case "repeat":
        result.repeat = "loop";
        break;
    }
  }
  return result;
}

export function animationFrame(
  animation: UiAnimation | undefined,
  ticks: number,
): UiAnimationFrame {
  if (!animation) return { opacity: 1, offset: [0, 0] };
  const elapsed = Math.max(0, ticks);
  let t =
    animation.repeat === "loop"
      ? (elapsed % animation.duration) / animation.duration
      : Math.min(1, elapsed / animation.duration);
  switch (animation.easing) {
    case "easeIn":
      t *= t;
      break;
    case "easeOut":
      t = 1 - (1 - t) * (1 - t);
      break;
    case "easeInOut":
      t = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
      break;
  }
  const mix = (from: number, to: number) => from + (to - from) * t;
  const [from, to] = animation.offset ?? [
    [0, 0],
    [0, 0],
  ];
  const [a, b] = animation.opacity ?? [1, 1];
  return { opacity: mix(a, b), offset: [mix(from[0], to[0]), mix(from[1], to[1])] };
}
