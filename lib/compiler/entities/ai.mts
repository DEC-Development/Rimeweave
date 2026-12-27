import { compileEntityPredicate } from "./predicate.mts";
import type {
  BehaviorControl,
  EntityBehavior,
  EntityCondition,
  TargetFamily,
} from "../../../sdk/entity-ai.mts";

// Only admit native targets with a known Bedrock family. Java matches their registry IDs.
export const nativeTargetFamilies = new Map([
  ["minecraft:iron_golem", "irongolem"],
  ["minecraft:snow_golem", "snowgolem"],
  ["minecraft:wandering_trader", "wandering_trader"],
]);

export const nativeRangedProjectiles = new Set([
  "minecraft:arrow", "minecraft:fireball", "minecraft:small_fireball", "minecraft:snowball", "minecraft:tnt",
]);

export const targetFamilies: readonly TargetFamily[] = [
  "player",
  "zombie",
  "skeleton",
  "creeper",
  "wolf",
  "pig",
  "cow",
  "rabbit",
  "monster", "villager", "spider", "witch", "slime",
];
const nativeControls: Record<EntityBehavior["kind"], readonly BehaviorControl[]> = {
  custom: [],
  wander: ["move"],
  lookAtPlayer: ["look"],
  randomLook: ["move", "look"],
  float: ["jump"],
  panic: ["move"],
  avoid: ["move"],
  tempt: ["move", "look"],
  breed: ["move", "look"],
  followParent: ["move"],
  findMount: ["move"],
  meleeAttack: ["move", "look"],
  rangedAttack: ["move", "look"],
  moveTowardsTarget: ["move"],
  leapAtTarget: ["jump", "move"],
  fleeSun: ["move"],
  openDoor: [],
  lookAtTarget: ["look"],
  summon: ["move", "look"],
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
  if(behavior.kind==="custom"&&(!/^[a-z][a-z0-9_]{0,31}$/.test(behavior.id)||typeof behavior.create!=="function"||!behavior.controls?.length))throw Error("Invalid custom goal: "+id);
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
      behavior.targets.some((target) => !targetFamilies.includes(target as TargetFamily) && !/^[a-z0-9_]+:[a-z][a-z0-9_]*$/.test(target))
    )
      throw Error("Invalid target families for " + id);
    if (behavior.kind === "avoid" && !(behavior.distance > 0))
      throw Error("Avoid requires distance for " + id);
  }
  if (behavior.kind === "findMount" && (
    !Number.isFinite(behavior.distance) || behavior.distance <= 0 ||
    !Number.isSafeInteger(behavior.startDelay) || behavior.startDelay < 0 || behavior.startDelay > 2147483647 ||
    !Number.isSafeInteger(behavior.maxFailedAttempts) || behavior.maxFailedAttempts < 1 || behavior.maxFailedAttempts > 2147483647
  )) throw Error("Invalid find mount behavior for " + id);
  if (behavior.kind === "tempt") validateFoods(behavior.items, id);
  if (behavior.kind === "leapAtTarget" && behavior.height !== undefined && (!Number.isFinite(behavior.height) || behavior.height <= 0 || behavior.height > 4)) throw Error("Invalid leap height: " + id);
  if(behavior.kind==="summon"){
    const valid=(value:number,min:number,max:number)=>Number.isFinite(value)&&value>=min&&value<=max;
    const integer=(value:number,min:number,max:number)=>Number.isInteger(value)&&valid(value,min,max);
    if(!/^[a-z0-9_]+:[a-z][a-z0-9_]*$/.test(behavior.entity)||!integer(behavior.count??1,1,32)||!integer(behavior.cap??8,1,128)||!integer(behavior.castTicks??20,1,1200)||!integer(behavior.cooldownTicks,1,72000)||!valid(behavior.radius??2,0.5,16)||!valid(behavior.range??16,1,64)||!valid(behavior.capRadius??16,1,64)||(behavior.capRadius??16)<(behavior.radius??2))throw Error("Invalid summon behavior: "+id);
  }
  if (behavior.kind === "rangedAttack") {
    for (const value of [behavior.maxInterval, behavior.burstShots, behavior.burstInterval])
      if (value !== undefined && (!Number.isSafeInteger(value) || value < 1 || value > 32767))
        throw Error("Invalid ranged timing for " + id);
    if ((behavior.maxInterval ?? behavior.interval) < behavior.interval)
      throw Error("Ranged maximum interval is shorter than minimum for " + id);
  }
  if (behavior.kind === "rangedAttack" && (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(behavior.projectile)||!(behavior.distance>0)||!Number.isInteger(behavior.interval)||behavior.interval<1))throw Error("Invalid ranged behavior for "+id);
  for (const key of ["trackTarget", "mustSee", "scared", "closeAfter"]) {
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
