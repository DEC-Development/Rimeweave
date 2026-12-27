import type { Config } from "../../project/types.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { VisualNumber } from "../../../sdk/entity-visuals.mts";
import type { AnimationAsset } from "../../compiler/entities/visuals.mts";
import { clipIdentifier } from "../../compiler/entities/motion.mts";
import { visualNumber } from "../../compiler/entities/visual-condition.mts";
import * as molang from "./entities/property-layout.mts";

export function bedrockMotionAssets(
  c: Config,
  entity: EntityPlan,
  assets: Record<string, AnimationAsset>,
  preAnimation?: string[],
) {
  function lower(value: unknown): unknown {
    if (typeof value === "function")
      return visualNumber(value as VisualNumber, entity, c.id, molang, true, false, "clip");
    if (Array.isArray(value)) return value.map(lower);
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, lower(child)]));
    return value;
  }
  const result = lower(assets) as Record<string, AnimationAsset>;
  // Bedrock's continuous linear form is a vector. Reserve pre/post pairs
  // for actual jumps and explicit spline keys. Decimal timestamps keep
  // whole seconds in order when JS serializes the object.
  for (const asset of Object.values(result)) {
    for (const channels of Object.values(asset.bones ?? {})) {
      for (const [name, data] of Object.entries(channels)) {
        if (!data || Array.isArray(data) || typeof data !== "object") continue;
        const entries = Object.entries(data).sort(([a], [b]) => Number(a) - Number(b));
        channels[name] = Object.fromEntries(entries.map(([stamp, frame]) => {
          const time = Number(stamp);
          const label = Number.isInteger(time) ? time.toFixed(1) : stamp;
          if (!frame || Array.isArray(frame) || typeof frame !== "object" || !("post" in frame))
            return [label, frame];
          if (!("pre" in frame) && frame.lerp_mode === "linear") return [label, frame.post];
          return [label, { pre: frame.post, ...frame }];
        }));
      }
    }
  }
  const channels = new Map<string, string>();
  function smooth(target: string) {
    if (!preAnimation) return target;
    const existing = channels.get(target);
    if (existing) return existing;
    const variable = "variable.rw_trail_" + channels.size;
    channels.set(target, variable);
    // Sample once per rendered frame. Seed the first pose without blending from rest.
    if (channels.size === 1)
      preAnimation.push("variable.rw_trail_mix=1.0-math.exp(-30.0*query.delta_time);");
    preAnimation.push(variable + "=math.lerprotate((" + variable + "??(" + target + "))," + target + ",variable.rw_trail_mix);");
    return variable;
  }
  // The trail solver reflects world Z. Bedrock's +Z spine bends in the
  // opposite horizontal direction. Convert local turns once, after lowering.
  for (const [name, clip] of Object.entries(entity.client?.clips ?? {})) {
    const bones = result[clipIdentifier(c, entity, name)]?.bones;
    for (const track of clip.tracks) {
      if (!track.trail && !track.worldYaw) continue;
      const rotation = bones?.[track.bone]?.rotation;
      if (!Array.isArray(rotation)) throw Error("Missing trail rotation: " + track.bone);
      if (track.trail) rotation[0] = smooth(rotation[0]);
      rotation[1] = smooth("-(" + rotation[1] + ")");
    }
  }
  return result;
}
