import type { EntityBehavior, EntityCondition } from "../../../../sdk/entity-ai.mts";
import { condition, controls, isTargetGoal, nativeTargetFamilies } from "../../../compiler/entities/ai.mts";
import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import { nativeStateId } from "../../../../sdk/entity-runtime.mts";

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
  target: "bedrock" | "netease",
  navigation?: string,
): Components {
  const b = behavior,
    speed = "speedMultiplier" in b ? (b.speedMultiplier ?? 1) : 1;
  const options: Record<string, unknown> = { priority: b.priority };
  if (target === "bedrock" && !isTargetGoal(b)) options.control_flags = controls(b);
  let name: string,
    properties: Record<string, unknown> = {};
  const filters = (targets: readonly string[]) => ({
    any_of: targets.map((value) => ({
      test: "is_family",
      subject: "other",
      value: nativeTargetFamilies.get(value) ?? value.replace(":", "_"),
    })),
  });
  switch (b.kind) {
    case "custom": throw Error("Custom goals are registered through the Bedrock runtime scheduler");
    case "wander":
      name =
        navigation === "fly"
          ? "random_fly"
          : navigation === "swim"
            ? "random_swim"
            : "random_stroll";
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
    case "findMount":
      if (target === "netease") return {};
      name = "find_mount";
      properties = {
        within_radius: b.distance,
        start_delay: b.startDelay,
        max_failed_attempts: b.maxFailedAttempts,
        mount_distance: 1.5,
      };
      break;
    case "meleeAttack":
      name = "melee_attack";
      properties = { speed_multiplier: speed, track_target: b.trackTarget ?? true };
      break;
    case "rangedAttack":
      return {
        "minecraft:behavior.ranged_attack": {
          ...options,
          speed_multiplier: speed,
          attack_interval_min: b.interval / 20,
          attack_interval_max: (b.maxInterval ?? b.interval) / 20,
          ...(b.burstShots ? {burst_shots:b.burstShots, burst_interval:(b.burstInterval??1)/20} : {}),
          attack_radius: b.distance,
        },
        "minecraft:shooter": { def: b.projectile },
      };
    case "moveTowardsTarget":
      name = "move_towards_target";
      properties = { speed_multiplier: speed, within_radius: b.distance ?? 16 };
      break;
    case "leapAtTarget":
      name = "leap_at_target";
      properties = { yd: b.height ?? 0.4, must_be_on_ground: true };
      break;
    case "fleeSun":
      name = "flee_sun";
      properties = { speed_multiplier: speed };
      break;
    case "openDoor":
      name = "open_door";
      properties = { close_door_after: b.closeAfter ?? true };
      break;
    case "lookAtTarget":
      name = "look_at_target";
      properties = { look_distance: b.distance ?? 16, probability: 1 };
      break;
    case "summon":
      name = "summon_entity";
      properties = {
        summon_choices: [
          {
            min_activation_range: 0,
            max_activation_range: b.range ?? 16,
            cooldown_time: b.cooldownTicks / 20,
            cast_duration: (b.castTicks ?? 20) / 20,
            weight: 1,
            sequence: [
              {
                shape: "circle",
                target: "self",
                base_delay: (b.castTicks ?? 20) / 20,
                delay_per_summon: 0,
                num_entities_spawned: b.count ?? 1,
                entity_type: b.entity,
                size: b.radius ?? 2,
                summon_cap: b.cap ?? 8,
                summon_cap_radius: b.capRadius ?? 16,
              },
            ],
          },
        ],
      };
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
  entity: EntityPlan,
  target: "bedrock" | "netease",
  groups: Record<string, Components>,
  events: Record<string, unknown>,
) {
  const triggers: { filters: Filter; event: string }[] = [],
    conditionalGroups: string[] = [];
  const property = namespace + ":state";
  let next = 0;
  function add(components: Components, behaviors: EntityBehavior[], state?: string) {
    const seat = components["minecraft:rideable"];
    if (target === "bedrock" && seat && typeof seat === "object" && entity.rideable?.passengers) {
      // FindMount uses the seat's rider families to select a mount.
      const localRiders = entity.rideable.passengers.flatMap(passenger =>
        typeof passenger === "string" ? [] : [namespace + "_" + passenger.id],
      );
      components["minecraft:rideable"] = { ...seat, family_types: ["player", ...localRiders] };
    }
    const scripts=behaviors.filter(behavior=>behavior.kind==="custom");
    for (const behavior of behaviors) {
      if(behavior.kind==="custom")continue;
      if (target === "netease" && "controls" in behavior && behavior.controls?.length)
        throw Error("Explicit goal controls require newer engine support on NetEase: " + entity.id);
      const goal = bedrockGoal(behavior, entity.followRange ?? 16, target, entity.navigation);
      if (!Object.keys(goal).length) continue;
      const when = condition(behavior);
      const blockers=scripts.filter(script=>controls(behavior).some(flag=>script.controls.includes(flag)));
      if(blockers.some(script=>script.priority>=behavior.priority))throw Error("Bedrock script goals must have higher priority than conflicting native goals: "+entity.id);
      if ((!when&&!blockers.length) || isTargetGoal(behavior)) {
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
      const decisions=[...(when?[bedrockCondition(when)]:[]),...blockers.map(script=>({test:"bool_property",subject:"self",domain:namespace+":rw_goal_"+script.id,value:false}))];
      const decision:Filter=decisions.length===1?decisions[0]:{all_of:decisions};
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
