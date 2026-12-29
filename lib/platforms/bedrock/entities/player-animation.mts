import type { Config } from "../../../project/types.mts";
import type { PlayerAnimation } from "../../../../sdk/motion.mts";
import type { Files } from "../../../build/artifacts.mts";
import { compilePlayerClips, nativePlayerBones, playerBones } from "../../../compiler/entities/player-animation.mts";
import { keyframes } from "../../../compiler/entities/keyframes.mts";
import { bedrockMotionAssets } from "../motion.mts";
import { bedrockVersion } from "../version.mts";

// 1.26.71 precomputes cubic keys, so they cannot contain Molang expressions.
// Sample constant sections before gating them, preserving exact keys and jumps.
function playerChannel(value: unknown, channel: string, gated: boolean) {
  if (!value || Array.isArray(value) || typeof value !== "object" ||
      !Object.values(value).some(frame => frame.lerp_mode === "catmullrom")) return value;
  const keys = keyframes(value, "player", channel);
  if (!gated && keys.every(key => [...key.pre, ...key.post].every(n => typeof n === "number")))
    return value;
  const result: Record<string, unknown> = {};
  const label = (t: number) => Number.isInteger(t) ? t.toFixed(1) : String(t);
  for (const [i, key] of keys.entries()) {
    const previous = keys[i - 1];
    if (previous && key.mode === 1) {
      const vectors = [keys[i - 2]?.post ?? previous.post, previous.post, key.pre, keys[i + 1]?.pre ?? key.pre];
      // A channel authored with dynamic expressions can only interpolate linearly.
      if (vectors.every(vector => vector.every(n => typeof n === "number"))) {
        for (let step = 1; step < 4; step++) {
          const t = step / 4;
          result[label(previous.time + (key.time - previous.time) * t)] = [0, 1, 2].map(axis => {
            const [a, b, c, d] = vectors.map(vector => Number(vector[axis]));
            return Number((b + 0.5 * t * (c - a + t *
              (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))).toFixed(6));
          });
        }
      }
    }
    result[label(key.time)] = key.pre.every((n, axis) => n === key.post[axis])
      ? key.post : { pre: key.pre, post: key.post, lerp_mode: "linear" };
  }
  return result;
}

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
    for (const [name, bone] of Object.entries(asset.bones ?? {})) {
      for (const [channel, data] of Object.entries(bone)) {
        const gated = (name === "root" || name === "waist") && (channel === "rotation" || channel === "position");
        const value = bedrockVersion(c) === "1.26.71" ? playerChannel(data, channel, gated) : data;
        bone[channel] = gated ? thirdPerson(value) : value;
      }
    }
  }
  files[prefix + "/animations/" + c.id + "_player_motions.json"] = JSON.stringify(
    { format_version: "1.8.0", animations: motions },
    null,
    2,
  );
}
