import { compileEntityPredicate } from "./predicate.mts";
import type {
  BehaviorControl,
  EntityBehavior,
  EntityCondition,
  TargetFamily,
} from "../../../sdk/entity-ai.mts";

export const targetFamilies: readonly TargetFamily[] = [
  "player",
  "zombie",
  "skeleton",
  "creeper",
  "wolf",
  "pig",
  "cow",
  "rabbit",
];
const nativeControls: Record<EntityBehavior["kind"], readonly BehaviorControl[]> = {
  wander: ["move"],
  lookAtPlayer: ["look"],
  randomLook: ["move", "look"],
  float: ["jump"],
  panic: ["move"],
  avoid: ["move"],
  tempt: ["move", "look"],
  breed: ["move", "look"],
  followParent: ["move"],
  meleeAttack: ["move", "look"],
  rangedAttack: ["move", "look"],
  moveTowardsTarget: ["move"],
  nearestTarget: [],
  retaliate: [],
};
export function isTargetGoal(behavior: EntityBehavior) {
  return behavior.kind === "nearestTarget" || behavior.kind === "retaliate";
}
export function controls(behavior: EntityBehavior): readonly BehaviorControl[] {
  return [
    ...new Set([
      ...nativeControls[behavior.kind],
      ...("controls" in behavior ? (behavior.controls ?? []) : []),
    ]),
  ];
}
export function condition(behavior: EntityBehavior) {
  const when = "when" in behavior ? behavior.when : undefined;
  return typeof when === "function" ? compileEntityPredicate(when) : when;
}
export function validateCondition(value: EntityCondition, depth = 0) {
  if (!value || typeof value !== "object" || depth > 16) throw Error("Invalid AI condition");
  if ("all" in value || "any" in value) {
    const children = "all" in value ? value.all : value.any;
    if (!Array.isArray(children) || !children.length) throw Error("Empty AI decision group");
    for (const child of children) validateCondition(child, depth + 1);
  } else if ("not" in value) validateCondition(value.not, depth + 1);
  else if (value.test === "health") {
    if (
      !["<", "<=", "==", "!=", ">=", ">"].includes(value.operator) ||
      !Number.isFinite(value.value) ||
      value.value < 0
    )
      throw Error("Invalid AI health condition");
  } else if (
    !["hasTarget", "inWater", "daytime", "onFire", "onGround"].includes(value.test) ||
    (value.value !== undefined && typeof value.value !== "boolean")
  )
    throw Error("Unknown or invalid AI condition");
}

export function validateBehaviorParameters(id: string, behavior: EntityBehavior) {
  if (!Object.hasOwn(nativeControls, behavior.kind))
    throw Error("Unknown entity behavior for " + id);
  if (
    "controls" in behavior &&
    behavior.controls !== undefined &&
    (!Array.isArray(behavior.controls) ||
      behavior.controls.some((c) => !["move", "look", "jump"].includes(c)))
  )
    throw Error("Invalid behavior controls for " + id);
  if ("when" in behavior && behavior.when !== undefined) validateCondition(condition(behavior)!);
  if (
    isTargetGoal(behavior) &&
    ("controls" in behavior || (behavior.kind === "retaliate" && "when" in behavior))
  )
    throw Error("Target goals use the separate target selector: " + id);
  for (const key of [
    "speedMultiplier",
    "distance",
    "walkSpeed",
    "sprintSpeed",
    "interval",
  ] as const) {
    const value = (behavior as unknown as Record<string, unknown>)[key];
    if (
      value !== undefined &&
      (typeof value !== "number" ||
        !Number.isFinite(value) ||
        value <= 0 ||
        (key === "interval" && !Number.isInteger(value)))
    )
      throw Error("Invalid " + key + " for " + id);
  }
  if (
    behavior.kind === "lookAtPlayer" &&
    behavior.probability !== undefined &&
    (!Number.isFinite(behavior.probability) || behavior.probability < 0 || behavior.probability > 1)
  )
    throw Error("Invalid look probability for " + id);
  if (behavior.kind === "avoid" || behavior.kind === "nearestTarget") {
    if (
      !Array.isArray(behavior.targets) ||
      !behavior.targets.length ||
      behavior.targets.some((target) => !targetFamilies.includes(target))
    )
      throw Error("Invalid target families for " + id);
    if (behavior.kind === "avoid" && !(behavior.distance > 0))
      throw Error("Avoid requires distance for " + id);
  }
  if (behavior.kind === "tempt") validateFoods(behavior.items, id);
  if (behavior.kind === "rangedAttack" && (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(behavior.projectile)||!(behavior.distance>0)||!Number.isInteger(behavior.interval)||behavior.interval<1))throw Error("Invalid ranged behavior for "+id);
  for (const key of ["trackTarget", "mustSee", "scared"]) {
    const value = (behavior as unknown as Record<string, unknown>)[key];
    if (value !== undefined && typeof value !== "boolean")
      throw Error("Invalid " + key + " for " + id);
  }
}
export function validateFoods(items: readonly string[], id: string) {
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.some((item) => typeof item !== "string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(item))
  )
    throw Error("Invalid food items for " + id);
}
