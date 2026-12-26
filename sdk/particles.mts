/** Namespaced identifier of a resource-pack particle effect. */
export type { ParticleLimits, ParticleEstimate } from "./particle-manager.mts";
export type ParticleId = `${string}:${string}`;

export interface ParticleLocation {
  readonly dimension: import("./game.mts").DimensionId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type ParticleVariables = Record<string, number>;
export type ParticleVariableValues<V extends ParticleVariables> = {
  readonly [K in keyof V]: number;
};

export interface ParticleExpressionContext<V extends ParticleVariables> {
  readonly vars: ParticleVariableValues<V>;
  readonly particle: {
    readonly age: number;
    readonly lifetime: number;
    readonly random: readonly [number, number, number, number];
  };
  readonly emitter: {
    readonly age: number;
    readonly random: readonly [number, number, number, number];
  };
  readonly frameAlpha: number;
}

export type ParticleExpression<V extends ParticleVariables> =
  number | ((context: ParticleExpressionContext<V>) => number);
type Vector2<V extends ParticleVariables> = readonly [ParticleExpression<V>, ParticleExpression<V>];
type Vector3<V extends ParticleVariables> = readonly [
  ParticleExpression<V>,
  ParticleExpression<V>,
  ParticleExpression<V>,
];
type Color<V extends ParticleVariables> = readonly [
  ParticleExpression<V>,
  ParticleExpression<V>,
  ParticleExpression<V>,
  ParticleExpression<V>,
];
type Direction<V extends ParticleVariables> = "outwards" | "inwards" | Vector3<V>;

export type ParticleShape<V extends ParticleVariables> = (
  | { kind: "point" }
  | { kind: "sphere"; radius: ParticleExpression<V>; surface?: boolean }
  /** Horizontal disc. Set surface to emit only from the rim. */
  | { kind: "disc"; radius: ParticleExpression<V>; surface?: boolean }
  | { kind: "box"; halfDimensions: Vector3<V>; surface?: boolean }
) & { offset?: Vector3<V>; direction?: Direction<V> };

export interface ParticleLoop {
  readonly activeTicks: number;
  readonly sleepTicks?: number;
  readonly cycles: number;
}

/** @internal Full elapsed ticks through the end of the last active window. */
export function particleLoopTicks({ activeTicks, sleepTicks = 0, cycles }: ParticleLoop): number {
  const total = activeTicks * cycles + sleepTicks * (cycles - 1);
  if (!Number.isSafeInteger(activeTicks) || activeTicks < 1 ||
      !Number.isSafeInteger(sleepTicks) || sleepTicks < 0 ||
      !Number.isSafeInteger(cycles) || cycles < 1 || total > 12000)
    throw Error("Particle loop must use whole ticks and finish within 12000 ticks");
  return total;
}

export interface ParticleDefinition<V extends ParticleVariables> {
  readonly wiki?: import("./wiki.mts").WikiNotes;
  /** Optional conservative cost for effects whose expressions cannot be bounded statically. */
  readonly estimate?: import("./particle-manager.mts").ParticleEstimate;
  readonly texture: `textures/${string}`;
  readonly material?: "cutout" | "translucent" | "additive" | "particles_alpha" | "particles_blend" | "particles_opaque";
  readonly emitter: {
    readonly rate:
      | { kind: "instant"; count: ParticleExpression<V> }
      /** One explicit spawn emits a batch. Count is rounded down and clamped to the declared cap. */
      | { kind: "manual"; count: ParticleExpression<V>; maxParticles: number }
      | { kind: "steady"; perSecond: ParticleExpression<V>; maxParticles: ParticleExpression<V> };
    readonly duration?: ParticleExpression<V>;
    /** Finite steady emission windows, with optional pauses and continuous emitter age. Replaces duration. */
    readonly loop?: ParticleLoop;
    readonly shape?: ParticleShape<V>;
  };
  readonly particle: {
    readonly lifetime: ParticleExpression<V>;
    /** Scalar speed along the emission direction, or the full initial velocity in blocks per second. */
    readonly speed?: ParticleExpression<V> | Vector3<V>;
    /** Initial angle in degrees and angular velocity in degrees per second. */
    readonly spin?: { angle?: ParticleExpression<V>; speed?: ParticleExpression<V> };
    readonly motion?: {
      acceleration?: Vector3<V>;
      drag?: ParticleExpression<V>;
      angularAcceleration?: ParticleExpression<V>;
      angularDrag?: ParticleExpression<V>;
    };
    readonly collision?: {
      enabled?: ParticleExpression<V>;
      radius?: ParticleExpression<V>;
      drag?: ParticleExpression<V>;
      restitution?: ParticleExpression<V>;
      expireOnContact?: boolean;
    };
    readonly appearance: {
      readonly size: Vector2<V>;
      readonly facing?: "lookat_xyz" | "lookat_y" | "rotate_xyz" | "rotate_y" | "direction_z";
      readonly lit?: boolean;
      readonly color?:
        | Color<V>
        | {
            interpolant: ParticleExpression<V>;
            gradient: Readonly<Record<string, string | Color<V>>>;
          };
      readonly uv?: {
        textureSize: readonly [number, number];
        origin?: Vector2<V>;
        size?: Vector2<V>;
        flipbook?: {
          step: Vector2<V>;
          framesPerSecond: ParticleExpression<V>;
          frames: ParticleExpression<V>;
          stretchToLifetime?: boolean;
          loop?: boolean;
        };
      };
    };
  };
}

export interface ParticleEffect<I extends ParticleId, V extends ParticleVariables> {
  readonly id: I;
  readonly variables: ParticleVariableValues<V>;
  readonly definition: ParticleDefinition<V>;
}

const captureByEffect = new WeakMap<object, () => ParticleVariables>();
const captureById = new Map<ParticleId, () => ParticleVariables>();

/** Declare a particle resource with a typed set of external variable defaults. */
export function defineParticle<const I extends ParticleId, V extends ParticleVariables>(
  id: I,
  variables: V,
  definition: ParticleDefinition<NoInfer<V>>,
): ParticleEffect<I, V>;
export function defineParticle<const I extends ParticleId, V extends ParticleVariables>(
  id: I,
  variables: V,
  definition: ParticleDefinition<NoInfer<V>>,
  capture?: () => ParticleVariables,
): ParticleEffect<I,V> {
  const effect = { id, variables, definition };
  if(capture) { captureByEffect.set(effect,capture); captureById.set(id,capture); }
  return effect;
}

/** Play a registered resource-pack particle effect at a world position. */
export interface ParticleAPI {
  spawn<I extends ParticleId, V extends ParticleVariables>(
    effect: ParticleEffect<I, V>,
    location: ParticleLocation,
    variables?: Partial<ParticleVariableValues<NoInfer<V>>>,
  ): void;
  spawn(
    effect: ParticleId,
    location: ParticleLocation,
    variables?: Readonly<ParticleVariables>,
  ): void;
}

export interface ParticleManager extends ParticleAPI {
  setLimits(options: import("./particle-manager.mts").ParticleLimits): void;
  readonly stats: { reserved: number; pending: number; active: number; dropped: number };
}

/** Shared argument normalization used by all runtime facades. */
export function resolveParticle(
  effect: ParticleId | { id: ParticleId; variables: ParticleVariables },
  overrides: Readonly<ParticleVariables> = {},
) {
  const id = typeof effect === "string" ? effect : effect.id;
  if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id))
    throw Error("Expected a namespaced particle identifier");
  if (typeof effect !== "string")
    for (const name of Object.keys(overrides)) {
      if (!Object.prototype.hasOwnProperty.call(effect.variables, name))
        throw Error("Unknown particle variable: " + name);
    }
  const capture = (typeof effect === "string" ? undefined : captureByEffect.get(effect)) ?? captureById.get(id);
  const variables = {
    ...(typeof effect === "string" ? {} : effect.variables), ...overrides, ...(capture?.() ?? {}),
  };
  for (const [name, value] of Object.entries(variables)) {
    if (!/^[a-z_][a-z0-9_]{0,63}$/.test(name) || !Number.isFinite(value))
      throw Error("Invalid particle variable: " + name);
  }
  if (Object.keys(variables).length > 128) throw Error("Too many particle variables");
  return { id, variables };
}
