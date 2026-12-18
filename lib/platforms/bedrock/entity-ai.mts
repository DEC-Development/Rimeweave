import type { EntityBehavior, EntityCondition } from "../../../sdk/entity-ai.mts";
import { condition, controls, isTargetGoal } from "../../compiler/entities/ai.mts";
import type { EntityDefinition } from "../../../sdk/entity.mts";
import { nativeStateId } from "../../../sdk/entity-runtime.mts";

type Components = Record<string, unknown>;
type Filter = Record<string, unknown>;
export function bedrockCondition(value: EntityCondition): Filter {
  if ("all" in value) return { all_of: value.all.map(bedrockCondition) };
  if ("any" in value) return { any_of: value.any.map(bedrockCondition) };
  if ("not" in value) return { none_of: [bedrockCondition(value.not)] };
  if (value.test === "health")
    return { test: "actor_health", subject: "self", operator: value.operator, value: value.value };
  const tests = {
    hasTarget: "has_target",
    inWater: "in_water",
    daytime: "is_daytime",
    onFire: "on_fire",
    onGround: "on_ground",
  };
  return { test: tests[value.test], subject: "self", value: value.value ?? true };
}
export function bedrockGoal(
  behavior: EntityBehavior,
  followRange: number,
  target: "bedrock" | "netease",navigation?:string,
): Components {
  const b = behavior,
    speed = "speedMultiplier" in b ? (b.speedMultiplier ?? 1) : 1;
  const options: Record<string, unknown> = { priority: b.priority };
  if (target === "bedrock" && !isTargetGoal(b)) options.control_flags = controls(b);
  let name: string,
    properties: Record<string, unknown> = {};
  const filters = (targets: readonly string[]) => ({
    any_of: targets.map((value) => ({ test: "is_family", subject: "other", value })),
  });
  switch (b.kind) {
    case "wander":
      name = navigation==="fly"?"random_fly":navigation==="swim"?"random_swim":"random_stroll";
      properties = { speed_multiplier: speed, interval: b.interval ?? 120 };
      break;
    case "lookAtPlayer":
      name = "look_at_player";
      properties = { look_distance: b.distance ?? 8, probability: b.probability ?? 0.02 };
      break;
    case "randomLook":
      name = "random_look_around";
      break;
    case "float":
      name = "float";
      break;
    case "panic":
      name = "panic";
      properties = { speed_multiplier: speed };
      break;
    case "avoid":
      name = "avoid_mob_type";
      properties = {
        entity_types: [
          {
            filters: filters(b.targets),
            max_dist: b.distance,
            walk_speed_multiplier: b.walkSpeed ?? 1,
            sprint_speed_multiplier: b.sprintSpeed ?? 1.5,
          },
        ],
      };
      break;
    case "tempt":
      name = "tempt";
      properties = {
        items: b.items,
        speed_multiplier: speed,
        can_get_scared: b.scared ?? false,
        within_radius: 10,
      };
      break;
    case "breed":
      name = "breed";
      properties = { speed_multiplier: speed };
      break;
    case "followParent":
      name = "follow_parent";
      properties = { speed_multiplier: speed };
      break;
    case "meleeAttack":
      name = "melee_attack";
      properties = { speed_multiplier: speed, track_target: b.trackTarget ?? true };
      break;
    case "rangedAttack":
      return {"minecraft:behavior.ranged_attack":{...options,speed_multiplier:speed,attack_interval_min:b.interval/20,attack_interval_max:b.interval/20,attack_radius:b.distance},"minecraft:shooter":{def:b.projectile}};
    case "moveTowardsTarget":
      name = "move_towards_target";
      properties = { speed_multiplier: speed, within_radius: b.distance ?? 16 };
      break;
    case "nearestTarget":
      name = "nearest_attackable_target";
      properties = {
        must_see: b.mustSee ?? true,
        within_radius: followRange,
        entity_types: [
          {
            filters: condition(b)
              ? { all_of: [filters(b.targets), bedrockCondition(condition(b)!)] }
              : filters(b.targets),
            max_dist: followRange,
            must_see: b.mustSee ?? true,
            ...(b.when ? { reevaluate_description: true } : {}),
          },
        ],
      };
      break;
    case "retaliate":
      name = "hurt_by_target";
      break;
  }
  return { ["minecraft:behavior." + name]: { ...options, ...properties } };
}

/** A sensor activates native goals only when eligibility changes; it never schedules movement. */
export function createBedrockAI(
  namespace: string,
  entity: EntityDefinition,
  target: "bedrock" | "netease",
  groups: Record<string, Components>,
  events: Record<string, unknown>,
) {
  const triggers: { filters: Filter; event: string }[] = [],
    conditionalGroups: string[] = [];
  const property = namespace + ":state";
  let next = 0;
  function add(components: Components, behaviors: EntityBehavior[], state?: string) {
    for (const behavior of behaviors) {
      if (target === "netease" && "controls" in behavior && behavior.controls?.length)
        throw Error("Explicit goal controls require newer engine support on NetEase: " + entity.id);
      const goal = bedrockGoal(behavior, entity.followRange ?? 16, target,entity.navigation);
      const when = condition(behavior);
      if (!when || isTargetGoal(behavior)) {
        Object.assign(components, goal);
        continue;
      }
      const group = namespace + ":rw_ai_" + next++;
      // Vanilla parrot uses has_component on an AI goal to detect the currently installed group.
      const goalComponent = Object.keys(goal)[0];
      const active = (value: boolean) => ({
        test: "has_component",
        subject: "self",
        operator: value ? "==" : "!=",
        value: goalComponent,
      });
      const decision = bedrockCondition(when);
      const stateFilter = state
        ? [{ test: "int_property", subject: "self", domain: property, value: nativeStateId(state) }]
        : [];
      conditionalGroups.push(group);
      groups[group] = goal;
      const on: Filter = { all_of: [...stateFilter, active(false), decision] };
      const off: Filter = { all_of: [...stateFilter, active(true), { none_of: [decision] }] };
      triggers.push({ filters: on, event: group + "_on" }, { filters: off, event: group + "_off" });
      // Guard the event itself in case another event changed the entity state in the meantime.
      events[group + "_on"] = { sequence: [{ filters: on, add: { component_groups: [group] } }] };
      events[group + "_off"] = {
        sequence: [{ filters: off, remove: { component_groups: [group] } }],
      };
    }
  }
  return { triggers, conditionalGroups, add };
}
