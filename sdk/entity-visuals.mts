/** Values available to animation controllers on a game client. Times are in seconds. */
export interface AnimationContext {
  readonly behavior: string | undefined;
  readonly moving: boolean;
  readonly onGround: boolean;
  readonly inWater: boolean;
  readonly onFire: boolean;
  readonly hurt: boolean;
  readonly health: number;
  readonly elapsed: number;
  /** Every animation in this state has played through at least once. */
  readonly finished: boolean;
}

export type AnimationPredicate = (state: AnimationContext) => boolean;
export type AnimationClip = `animation.${string}`;
export type VisualVector = readonly [number, number, number];

export interface AnimationPlayback {
  readonly clip: string;
  readonly weight?: number;
  readonly when?: AnimationPredicate;
}

/** A client effect played once when the animation enters its state. */
export type AnimationEffect =
  | { readonly particle: `${string}:${string}`; readonly locator?: string }
  | { readonly sound: string; readonly locator?: string };

export interface AnimationPose {
  readonly play?: readonly (string | AnimationPlayback)[];
  /** Time spent cross-fading out of this state, in game ticks. */
  readonly blendTicks?: number;
  readonly effects?: readonly AnimationEffect[];
  /** Single-shot effects fired when the state's animation clock reaches the specified tick. */
  readonly cues?: readonly { readonly tick: number; readonly effect: AnimationEffect }[];
}

export interface AnimationState extends AnimationPose {
  /** Evaluated in order. The first matching transition is taken. */
  readonly transitions?: readonly { readonly to: string; readonly when: AnimationPredicate }[];
}

export interface AnimationController {
  readonly initial: string;
  readonly states: Readonly<Record<string, AnimationState>>;
}

export interface ModelLocator {
  readonly bone: string;
  /** Offset from the bone pivot, in model pixels. */
  readonly offset?: VisualVector;
  readonly rotation?: VisualVector;
}

export interface EntityMaterial {
  readonly blend?: "opaque" | "cutout" | "translucent";
  readonly cull?: boolean;
  /** Full-bright rendering, independent of ambient light. */
  readonly emissive?: boolean;
  readonly tint?: readonly [red: number, green: number, blue: number, alpha: number];
}

export interface EntityRenderLayer {
  readonly texture: `textures/${string}`;
  readonly material?: EntityMaterial;
  /** Exact bone names to render. Omitted means every bone. */
  readonly bones?: readonly string[];
  readonly when?: AnimationPredicate;
}

export interface EntityRendering {
  readonly material?: EntityMaterial;
  readonly visibility?: Readonly<Record<string, AnimationPredicate>>;
  readonly layers?: readonly EntityRenderLayer[];
}

export interface EntityClientDefinition {
  readonly texture: string;
  readonly geometry: string;
  /** Imported native material identifier. New projects can use render.material. */
  readonly material?: string;
  readonly renderController?: string;
  readonly animations?: Readonly<Record<string, AnimationClip | `controller.animation.${string}`>>;
  /** Legacy Bedrock playback aliases and weight expressions. */
  readonly animate?: (string | Record<string, string>)[];
  /** Client-only locomotion and other visual state transitions. Server behavior states can also declare animation poses. */
  readonly controller?: AnimationController;
  readonly locators?: Readonly<Record<string, ModelLocator>>;
  readonly render?: EntityRendering;
}
