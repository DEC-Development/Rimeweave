import type { Config } from "../../../project/types.mts";
import type { PlayerAnimation } from "../../../../sdk/motion.mts";
import type { Files } from "../../../build/artifacts.mts";
import { compilePlayerClips, nativePlayerBones, playerBones } from "../../../compiler/entities/player-animation.mts";
import { bedrockMotionAssets } from "../motion.mts";

export function bedrockPlayerAnimations(
  c: Config,
  animations: readonly PlayerAnimation[],
  files: Files,
  prefix: string,
) {
  if (!animations.length) return;
  const { entity, assets } = compilePlayerClips(c, animations);
  for (const asset of Object.values(assets)) {
    delete asset.motionCues;
    if (!asset.bones) continue;
    asset.bones = Object.fromEntries(
      Object.entries(asset.bones).map(([name, channels]) => [
        nativePlayerBones[playerBones.indexOf(name as (typeof playerBones)[number])],
        channels,
      ]),
    );
  }
  // A one-tick clip replaces the active animation without overriding the player's pose.
  assets[`animation.${c.id}.player.stop`] = { animation_length: 0.05, loop: false };
  const motions = bedrockMotionAssets(c, entity, assets);
  // Keep the hands in view during whole-body turns and lunges. Leave the local arm and grip keys intact.
  function thirdPerson(value: unknown): unknown {
    if (Array.isArray(value))
      return value.map((n) => n === 0 ? 0 : `variable.is_first_person ? 0.0 : (${n})`);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, thirdPerson(v)]));
  }
  for (const asset of Object.values(motions)) {
    for (const name of ["root", "waist"]) {
      const bone = asset.bones?.[name];
      if (bone?.rotation) bone.rotation = thirdPerson(bone.rotation);
      if (bone?.position) bone.position = thirdPerson(bone.position);
    }
  }
  files[prefix + "/animations/" + c.id + "_player_motions.json"] = JSON.stringify(
    { format_version: "1.8.0", animations: motions },
    null,
    2,
  );
}
