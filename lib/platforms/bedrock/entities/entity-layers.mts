import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type { EntityClientDefinition } from "../../../../sdk/entity-visuals.mts";

interface BedrockLayer {
  geometry: string;
  materials: Record<string, string>;
  renderController: string;
  animations: Record<string, string>;
  animate: NonNullable<EntityClientDefinition["animate"]>;
  preAnimation?: string[];
  particleEffects?: Record<string, string>;
}

// Client format 1.10 puts controllers and clips in the same alias table.
const vexControllers = {
  humanoid_base_pose_controller: "controller.animation.humanoid.base_pose",
  look_at_target_controller: "controller.animation.humanoid.look_at_target",
  move_controller: "controller.animation.humanoid.move",
  riding_controller: "controller.animation.humanoid.riding",
  holding_controller: "controller.animation.humanoid.holding",
  brandish_spear_controller: "controller.animation.humanoid.brandish_spear",
  charging_controller: "controller.animation.humanoid.charging",
  attack_controller: "controller.animation.humanoid.attack",
  sneaking_controller: "controller.animation.humanoid.sneaking",
  bob_controller: "controller.animation.humanoid.bob",
  damage_nearby_mobs_controller: "controller.animation.humanoid.damage_nearby_mobs",
  bow_and_arrow_controller: "controller.animation.humanoid.bow_and_arrow",
  swimming_controller: "controller.animation.humanoid.swimming",
  use_item_progress_controller: "controller.animation.humanoid.use_item_progress",
  vex_move_controller: "controller.animation.vex.move",
};

const layers: Record<string, BedrockLayer> = {
  BAT: {
    geometry: "geometry.bat",
    materials: { default: "bat" },
    renderController: "controller.render.bat",
    animations: {
      resting: "animation.bat.resting",
      flying: "animation.bat.flying",
      move_controller: "controller.animation.bat.move",
    },
    animate: ["move_controller"],
  },
  BLAZE: {
    geometry: "geometry.blaze",
    materials: { body: "blaze_head", head: "blaze_body" },
    renderController: "controller.render.blaze",
    animations: {
      look_at_target: "animation.common.look_at_target",
      move: "animation.blaze.move",
      move_controller: "controller.animation.blaze.move",
      flame_controller: "controller.animation.blaze.flame",
    },
    animate: ["move_controller", "flame_controller"],
    particleEffects: { charged_flames: "minecraft:mobflame_emitter" },
  },
  CHICKEN: {
    geometry: "geometry.chicken",
    materials: { default: "chicken", legs: "chicken_legs" },
    renderController: "controller.render.chicken",
    animations: {
      move: "animation.chicken.move",
      general: "animation.chicken.general.v1.0",
      look_at_target: "animation.common.look_at_target",
      baby_transform: "animation.chicken.baby_transform",
    },
    animate: ["general", { move: "query.modified_move_speed" }, "look_at_target", { baby_transform: "query.is_baby" }],
  },
  IRON_GOLEM: {
    geometry: "geometry.irongolem",
    materials: { default: "iron_golem" },
    renderController: "controller.render.iron_golem",
    animations: {
      walk: "animation.iron_golem.walk",
      move: "animation.iron_golem.move",
      walk_to_target: "animation.iron_golem.walk_to_target",
      move_to_target: "animation.iron_golem.move_to_target",
      attack: "animation.iron_golem.attack",
      flower: "animation.iron_golem.flower",
      look_at_target: "animation.common.look_at_target",
      move_controller: "controller.animation.iron_golem.move",
      arm_controller: "controller.animation.iron_golem.arm_movement",
    },
    animate: ["look_at_target", "move_controller", "arm_controller"],
    preAnimation: [
      "variable.modified_tcos0 = Math.clamp(((Math.cos(query.modified_distance_moved * 13.5) * Math.min(query.modified_move_speed, 0.6) / variable.gliding_speed_value) * 25.0), -12.5, 12.5);",
    ],
  },
  SPIDER: {
    geometry: "geometry.spider",
    materials: { default: "spider", invisible: "spider_invisible" },
    renderController: "controller.render.spider",
    animations: {
      default_leg_pose: "animation.spider.default_leg_pose",
      look_at_target: "animation.spider.look_at_target",
      walk: "animation.spider.walk",
      move_controller: "controller.animation.spider.move",
    },
    animate: ["move_controller"],
  },
  VEX: {
    geometry: "geometry.vex",
    materials: { default: "vex" },
    renderController: "controller.render.default",
    animations: {
      humanoid_base_pose: "animation.humanoid.base_pose.v1.0",
      look_at_target_default: "animation.humanoid.look_at_target.default.v1.0",
      look_at_target_gliding: "animation.humanoid.look_at_target.gliding.v1.0",
      look_at_target_swimming: "animation.humanoid.look_at_target.swimming.v1.0",
      move: "animation.humanoid.move.v1.0",
      "riding.arms": "animation.humanoid.riding.arms.v1.0",
      "riding.legs": "animation.humanoid.riding.legs.v1.0",
      holding: "animation.humanoid.holding.v1.0",
      brandish_spear: "animation.humanoid.brandish_spear.v1.0",
      charging: "animation.humanoid.charging.v1.0",
      "attack.rotations": "animation.vex.attack.rotations.v1.0",
      sneaking: "animation.humanoid.sneaking.v1.0",
      bob: "animation.humanoid.bob.v1.0",
      damage_nearby_mobs: "animation.humanoid.damage_nearby_mobs.v1.0",
      bow_and_arrow: "animation.humanoid.bow_and_arrow.v1.0",
      swimming: "animation.humanoid.swimming.v1.0",
      use_item_progress: "animation.humanoid.use_item_progress.v1.0",
      vex_move: "animation.vex.move",
      ...vexControllers,
    },
    animate: Object.keys(vexControllers),
    preAnimation: [
      "variable.tcos0 = (Math.cos(query.modified_distance_moved * 38.17) * query.modified_move_speed / variable.gliding_speed_value) * 57.3;",
      "variable.attackbodyroty = Math.sin(Math.sqrt(variable.attack_time) * 360.0) * 11.46;",
    ],
  },
};

export function bedrockEntityLayer({ appearance, client }: EntityPlan) {
  const needsModel = !client && appearance?.scale !== undefined;
  if (appearance?.model !== "layer" || (!needsModel && appearance.animation !== "native")) return;
  const name = appearance.layer;
  if (!name || !Object.hasOwn(layers, name)) throw Error("Missing Bedrock model layer: " + name);
  return layers[name];
}
