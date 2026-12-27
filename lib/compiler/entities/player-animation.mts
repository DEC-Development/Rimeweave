import type { PlayerAnimation } from "../../../sdk/motion.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { Config } from "../../project/types.mts";
import type { ModelBone } from "./visuals.mts";
import { motionAssets } from "./motion.mts";

export const playerModelBones = ["head", "body", "rightArm", "leftArm", "rightLeg", "leftLeg"] as const;
// The humanoid's parent pivots and grip are separate from the six visible model parts.
export const playerBones = [...playerModelBones, "root", "waist", "rightItem"] as const;
export const nativePlayerBones = playerBones.map((bone) => bone.toLowerCase());
export function playerAnimationEntity(animations: readonly PlayerAnimation[]): EntityPlan {
  const clips = Object.fromEntries(animations.map((animation) => [animation.id, animation.clip]));
  return {
    id: "player",
    health: 20,
    size: { width: 0.6, height: 1.8 },
    client: { texture: "textures/entity/steve", geometry: "geometry.humanoid", clips },
  };
}
export function compilePlayerClips(c: Config, animations: readonly PlayerAnimation[]) {
  if (animations.some((animation) => animation.id === "stop"))
    throw Error("Reserved player animation name: stop");
  if (new Set(animations.map((animation) => animation.id)).size !== animations.length)
    throw Error("Duplicate player animation ID");
  const entity = playerAnimationEntity(animations);
  const bones = new Map<string, ModelBone>(playerBones.map((name) => [name, { name }]));
  // Player models have no project-owned locators. Use the gameplay timeline for skill effects.
  for (const animation of animations)
    if (animation.clip.cues.length)
      throw Error("Player motion effects belong to the gameplay action timeline: " + animation.id);
  return { entity, bones, assets: motionAssets(c, entity, bones) };
}
