import type { MotionClip } from "./motion.mts";

/** Values available to animation controllers on a game client. Times are in seconds. */
export interface AnimationContext {
  readonly behavior: string | undefined;
  readonly moving: boolean;
  /** Normalized client movement intensity. */
  readonly speed: number;
  /** Client entity lifetime, in seconds. */
  readonly age: number;
  readonly onGround: boolean;
  readonly inWater: boolean;
  readonly onFire: boolean;
  readonly hurt: boolean;
  readonly health: number;
  readonly elapsed: number;
  /** Every animation in this state has played through at least once. */
  readonly finished: boolean;
  /** At least one active animation in the current state has played through once. */
  readonly anyFinished: boolean;
  /** Look angles relative to the body, in degrees. */
  readonly lookPitch: number;
  readonly lookYaw: number;
  readonly bodyYaw: number;
  readonly sneaking: boolean;
  readonly swimming: boolean;
  readonly usingItem: boolean;
  readonly baby: boolean;
  readonly groundSpeed: number;
  /** Distance travelled by the walk animation, in blocks. */
  readonly distanceMoved: number;
  readonly sprinting: boolean;
  readonly jumping: boolean;
  readonly attackProgress: number;
  readonly hasTarget: boolean;
  readonly targetPitch: number;
  readonly targetYaw: number;
}

export type AnimationPredicate = (state: AnimationContext) => boolean;
export type VisualNumber = number | ((state: AnimationContext) => number);
export type AnimationClip = `animation.${string}`;
export type VisualVector = readonly [number, number, number];

export interface AnimationPlayback {
  /** A named clip or a named visual controller. */
  readonly clip: string;
  readonly weight?: VisualNumber;
  readonly when?: AnimationPredicate;
}

/** A client effect played once when the animation enters its state. */
export type AnimationEffect =
  | { readonly particle: `${string}:${string}`; readonly locator?: string }
  | { readonly sound: string; readonly locator?: string };

/** A state-owned steady particle emitter. In local space existing particles follow the animated locator. */
export interface AnimationAttachment {
  readonly particle: `${string}:${string}`;
  readonly locator: string;
  readonly space?: "world" | "local";
}

export interface AnimationPose {
  readonly play?: readonly (string | AnimationPlayback)[];
  /** Time spent cross-fading out of this state, in game ticks. */
  readonly blendTicks?: number;
  readonly effects?: readonly AnimationEffect[];
  readonly attachments?: readonly AnimationAttachment[];
  /** Single-shot effects fired when the state's animation clock reaches the specified tick. */
  readonly cues?: readonly { readonly tick: number; readonly effect: AnimationEffect }[];
}

export interface AnimationCueContext {
  readonly state: string;
  readonly tick: number;
}

/** Server callbacks share the behavior state's native animation clock. */
export type BehaviorAnimationCue = { readonly tick: number } & (
  | {
      readonly effect: AnimationEffect;
      readonly run?: (entity: import("./runtime.d.mts").Entity, cue: AnimationCueContext) => void;
    }
  | {
      readonly effect?: AnimationEffect;
      readonly run: (entity: import("./runtime.d.mts").Entity, cue: AnimationCueContext) => void;
    }
);

export interface BehaviorAnimationPose extends Omit<AnimationPose, "cues"> {
  readonly cues?: readonly BehaviorAnimationCue[];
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
  readonly blend?: "opaque" | "cutout" | "translucent" | "additive";
  readonly cull?: boolean;
  /** Full-bright rendering, independent of ambient light. */
  readonly emissive?: boolean;
  readonly depthWrite?: boolean;
  readonly depthTest?: "lessEqual" | "always";
  /** Each channel supports a compiled TS expression. */
  readonly tint?: readonly [
    red: VisualNumber,
    green: VisualNumber,
    blue: VisualNumber,
    alpha: VisualNumber,
  ];
  /** Normalized texture coordinates, applied as scale then offset. */
  readonly uv?: {
    readonly offset?: readonly [VisualNumber, VisualNumber];
    readonly scale?: readonly [VisualNumber, VisualNumber];
  };
}

export interface EntityRenderLayer {
  readonly texture: `textures/${string}`;
  readonly material?: EntityMaterial;
  /** Exact bone names to render. Omitted means every bone. */
  readonly bones?: readonly string[];
  readonly when?: AnimationPredicate;
  /** Select the first matching texture, falling back to texture. */
  readonly variants?: readonly {
    readonly texture: `textures/${string}`;
    readonly when: AnimationPredicate;
  }[];
}

export interface EntityRendering {
  readonly material?: EntityMaterial;
  readonly visibility?: Readonly<Record<string, AnimationPredicate>>;
  readonly layers?: readonly EntityRenderLayer[];
}

export interface EntityClientDefinition {
  readonly properties?: readonly import("./visual-property.mts").VisualProperty[];
  /** Two-tone spawn egg on Bedrock and NetEase. Colors are #RRGGBB. */
  readonly spawnEgg?: { readonly base: `#${string}`; readonly spots: `#${string}` };
  /** Bones whose animated model cubes are available through entity.model on the server. */
  readonly hitboxes?: readonly string[];
  readonly texture: string;
  readonly geometry: string;
  /** Import animation aliases, effect names and client parameters from an existing asset. */
  readonly importFrom?: `imports/${string}.json`;
  /** Imported native material identifier. New projects can use render.material. */
  readonly material?: string;
  readonly renderController?: string;
  /** Shared animation clips authored in TypeScript. Names can be used directly by actions. */
  /** Named client-side quantities shared by imported animation expressions. */
  /** Map effects referenced by imported clip files to portable resource identifiers. */
  readonly effects?: Readonly<Record<string, AnimationEffect>>;
  readonly parameters?: Readonly<Record<string, VisualNumber>>;
  readonly clips?: Readonly<Record<string, MotionClip>>;
  /** Independent visual state machines. Refer to their names in play to nest machines or bind actions. */
  readonly controllers?: Readonly<Record<string, AnimationController>>;
  readonly animations?: Readonly<Record<string, AnimationClip | `controller.animation.${string}`>>;
  /** Legacy Bedrock playback aliases and weight expressions. */
  readonly animate?: (string | Record<string, string>)[];
  /** Client-only locomotion and other visual state transitions. Server behavior states can also declare animation poses. */
  readonly controller?: AnimationController;
  readonly locators?: Readonly<Record<string, ModelLocator>>;
  readonly render?: EntityRendering;
}
