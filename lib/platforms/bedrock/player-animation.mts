import type { Config } from "../../project/types.mts";
import type { PlayerAnimation } from "../../../sdk/motion.mts";
import type { Files } from "../../build/artifacts.mts";
import { compilePlayerClips, nativePlayerBones, playerBones } from "../../compiler/entities/player-animation.mts";
import { bedrockMotionAssets } from "../../compiler/entities/motion.mts";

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
  files[prefix + "/animations/rw_player_motions.json"] = JSON.stringify(
    { format_version: "1.8.0", animations: bedrockMotionAssets(c, entity, assets) },
    null,
    2,
  );
}
