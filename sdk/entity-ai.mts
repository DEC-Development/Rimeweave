/** A native goal owns these controls while running. Lower priority numbers take precedence. */
export type BehaviorControl = "move" | "look" | "jump";
export type TargetFamily =
  | "player"
  | "zombie"
  | "skeleton"
  | "creeper"
  | "wolf"
  | "pig"
  | "cow"
  | "rabbit"
  | "monster"
  | "villager"
  | "spider"
  | "witch"
  | "slime";
/** A family or a Rimeweave entity's namespaced ID. */
export type EntityTarget = TargetFamily | `${string}:${string}`;
export type EntityCondition =
  | { all: readonly EntityCondition[] }
  | { any: readonly EntityCondition[] }
  | { not: EntityCondition }
  | { test: "health"; operator: "<" | "<=" | "==" | "!=" | ">=" | ">"; value: number }
  | { test: "hasTarget" | "inWater" | "daytime" | "onFire" | "onGround"; value?: boolean };

export interface EntityDecisionContext {
  readonly health: number;
  readonly hasTarget: boolean;
  readonly inWater: boolean;
  readonly daytime: boolean;
  readonly onFire: boolean;
  readonly onGround: boolean;
}
export type EntityPredicate = (self: EntityDecisionContext) => boolean;
export interface ScriptGoalController {
  canStart(): boolean;
  canContinue?(): boolean;
  onStart?(): void;
  onTick?(): void;
  onStop?(): void;
}
export interface ScriptGoalOptions {
  readonly id: string;
  readonly controls: readonly BehaviorControl[];
  /** Owns independent state for each loaded entity. */
  create(entity: import("./runtime.d.mts").Entity): ScriptGoalController;
}
interface Priority {
  priority: number;
}
interface ActionGoal extends Priority {
  /** Additional exclusive controls, in addition to those required by the native goal. */
  controls?: readonly BehaviorControl[];
  /** Checked both before starting and while running. */
  when?: EntityCondition | EntityPredicate;
}
interface Speed {
  speedMultiplier?: number;
}
export type EntityBehavior =
  | (Priority & ScriptGoalOptions & { kind: "custom" })
  | (ActionGoal & Speed & { kind: "wander"; interval?: number })
  | (ActionGoal & { kind: "lookAtPlayer"; distance?: number; probability?: number })
  | (ActionGoal & { kind: "randomLook" })
  | (ActionGoal & { kind: "float" })
  | (ActionGoal & Speed & { kind: "panic" })
  | (ActionGoal & Speed & { kind: "breed" })
  | (ActionGoal & Speed & { kind: "followParent" })
  | (ActionGoal & {
      kind: "findMount";
      distance: number;
      startDelay: number;
      maxFailedAttempts: number;
    })
  | (ActionGoal & Speed & { kind: "meleeAttack"; trackTarget?: boolean })
  | (ActionGoal &
      Speed & {
        kind: "rangedAttack";
        projectile: `${string}:${string}`;
        /** Ticks between volleys at the outer range, and ticks between consecutive shots. */
        maxInterval?: number;
        burstShots?: number;
        burstInterval?: number;
        interval: number;
        distance: number;
      })
  | (ActionGoal & Speed & { kind: "moveTowardsTarget"; distance?: number })
  | (ActionGoal & { kind: "leapAtTarget"; height?: number })
  | (ActionGoal & Speed & { kind: "fleeSun" })
  | (ActionGoal & { kind: "openDoor"; closeAfter?: boolean })
  | (ActionGoal & { kind: "lookAtTarget"; distance?: number })
  | (ActionGoal & {
      kind: "summon";
      entity: `${string}:${string}`;
      count?: number;
      radius?: number;
      range?: number;
      castTicks?: number;
      cooldownTicks: number;
      cap?: number;
      capRadius?: number;
    })
  | (ActionGoal & {
      kind: "avoid";
      targets: readonly EntityTarget[];
      distance: number;
      walkSpeed?: number;
      sprintSpeed?: number;
    })
  | (ActionGoal &
      Speed & { kind: "tempt"; items: readonly `${string}:${string}`[]; scared?: boolean })
  | (Priority & {
      kind: "nearestTarget";
      targets: readonly EntityTarget[];
      mustSee?: boolean;
      when?: EntityCondition | EntityPredicate;
    })
  | (Priority & { kind: "retaliate" });

export interface EntityBreeding {
  foods: readonly `${string}:${string}`[];
}

type GoalKind = EntityBehavior["kind"];
type Goal<K extends GoalKind> = Extract<EntityBehavior, { kind: K }>;
type Options<K extends GoalKind> = Omit<Goal<K>, "kind" | "priority" | "when"> &
  ("when" extends keyof Goal<K> ? { when?: EntityPredicate } : {});
function optional<K extends GoalKind>(kind: K) {
  return (priority: number, options: Options<K> = {} as Options<K>): Goal<K> =>
    ({ ...options, kind, priority }) as Goal<K>;
}
function required<K extends GoalKind>(kind: K) {
  return (priority: number, options: Options<K>): Goal<K> =>
    ({ ...options, kind, priority }) as Goal<K>;
}
/** Declare native behavior with ordinary TypeScript calls and predicate functions. */
export const ai = {
  custom: required("custom"),
  float: optional("float"),
  panic: optional("panic"),
  avoid: required("avoid"),
  tempt(priority: number, options: Omit<Options<"tempt">, "items"> & {
    items: readonly (Goal<"tempt">["items"][number] | import("./resource.mts").ItemRef)[];
  }) {
    return { ...options, kind: "tempt" as const, priority };
  },
  breed: optional("breed"),
  followParent: optional("followParent"),
  findMount: required("findMount"),
  wander: optional("wander"),
  lookAtPlayer: optional("lookAtPlayer"),
  randomLook: optional("randomLook"),
  nearestTarget: required("nearestTarget"),
  retaliate: optional("retaliate"),
  meleeAttack: optional("meleeAttack"),
  rangedAttack<P extends Goal<"rangedAttack">["projectile"] | import("./resource.mts").EntityRef>(
    priority: number,
    options: Omit<Options<"rangedAttack">, "projectile"> & { projectile: P },
  ) {
    return { ...options, kind: "rangedAttack" as const, priority };
  },
  moveTowardsTarget: optional("moveTowardsTarget"),
  leapAtTarget: optional("leapAtTarget"),
  fleeSun: optional("fleeSun"),
  openDoor: optional("openDoor"),
  lookAtTarget: optional("lookAtTarget"),
  summon: required("summon"),
};
