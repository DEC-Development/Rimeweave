/** A native goal owns these controls while running. Lower priority numbers take precedence. */
export type BehaviorControl = "move" | "look" | "jump";
export type TargetFamily =
  "player" | "zombie" | "skeleton" | "creeper" | "wolf" | "pig" | "cow" | "rabbit";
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
  | (ActionGoal & Speed & { kind: "wander"; interval?: number })
  | (ActionGoal & { kind: "lookAtPlayer"; distance?: number; probability?: number })
  | (ActionGoal & { kind: "randomLook" })
  | (ActionGoal & { kind: "float" })
  | (ActionGoal & Speed & { kind: "panic" })
  | (ActionGoal & Speed & { kind: "breed" })
  | (ActionGoal & Speed & { kind: "followParent" })
  | (ActionGoal & Speed & { kind: "meleeAttack"; trackTarget?: boolean })
  | (ActionGoal & Speed & { kind: "rangedAttack"; projectile: `${string}:${string}`; interval: number; distance: number })
  | (ActionGoal & Speed & { kind: "moveTowardsTarget"; distance?: number })
  | (ActionGoal & {
      kind: "avoid";
      targets: readonly TargetFamily[];
      distance: number;
      walkSpeed?: number;
      sprintSpeed?: number;
    })
  | (ActionGoal &
      Speed & { kind: "tempt"; items: readonly `${string}:${string}`[]; scared?: boolean })
  | (Priority & {
      kind: "nearestTarget";
      targets: readonly TargetFamily[];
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
  float: optional("float"),
  panic: optional("panic"),
  avoid: required("avoid"),
  tempt: required("tempt"),
  breed: optional("breed"),
  followParent: optional("followParent"),
  wander: optional("wander"),
  lookAtPlayer: optional("lookAtPlayer"),
  randomLook: optional("randomLook"),
  nearestTarget: required("nearestTarget"),
  retaliate: optional("retaliate"),
  meleeAttack: optional("meleeAttack"),
  rangedAttack: required("rangedAttack"),
  moveTowardsTarget: optional("moveTowardsTarget"),
};
