import type { Config } from "../../project/types.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { AnimationAsset, ModelBone } from "./visuals.mts";
import type { VisualNumber } from "../../../sdk/entity-visuals.mts";
import { solveLimb } from "./ik.mts";
import { visualNumber } from "./visual-condition.mts";

export function clipIdentifier(c: Config, entity: EntityPlan, name: string): string {
  return Object.hasOwn(entity.client?.clips ?? {}, name)
    ? `animation.${c.id}.${entity.id}.${name}`
    : (entity.client?.animations?.[name] ?? name);
}

export function motionAssets(
  c: Config,
  entity: EntityPlan,
  bones: Map<string, ModelBone>,
): Record<string, AnimationAsset> {
  const assets: Record<string, AnimationAsset> = {};
  for (const [name, clip] of Object.entries(entity.client?.clips ?? {})) {
    if (!/^[a-z][a-z0-9_]*$/.test(name) || !Number.isFinite(clip.duration) || clip.duration < 0)
      throw Error("Invalid motion name or duration: " + name);
    if (
      !["once", "loop", "hold"].includes(clip.repeat) ||
      (clip.repeat === "loop" && !clip.duration)
    )
      throw Error("Invalid motion repeat: " + name);
    const channels: NonNullable<AnimationAsset["bones"]> = {};
    for(const chain of clip.drivenChains??[]){
      for(const [i,name] of chain.entries()){
        const joint=bones.get(name);
        if(!joint?.pivot || joint.rotation?.some(v=>v!==0))throw Error("IK requires unrotated pivots: "+name);
        if(!i){
          if(joint.parent) throw Error("Live IK must start at a model root: "+name);
          continue;
        }
        const prev=bones.get(chain[i-1])!.pivot!;
        if(joint.parent!==chain[i-1] || joint.pivot[0]!==prev[0] || joint.pivot[2]!==prev[2] || joint.pivot[1]>=prev[1])
          throw Error("Expected a continuous downward IK chain: "+name);
      }
    }
    const solved = (clip.chains ?? []).flatMap(chain => solveLimb(chain, bones));
    for (const track of [...clip.tracks, ...solved]) {
      if (!bones.has(track.bone)) throw Error("Unknown animated bone: " + track.bone);
      if (!["rotation", "position", "scale"].includes(track.property))
        throw Error("Unknown bone motion property: " + track.property);
      const bone = (channels[track.bone] ??= {});
      if (Object.hasOwn(bone, track.property))
        throw Error("Repeated bone motion: " + track.bone + "." + track.property);
      if (!track.keys.length) throw Error("Empty bone motion: " + track.bone);
      let last = -1;
      const frames: Record<string, unknown> = {};
      for (const [index, key] of track.keys.entries()) {
        if (
          !Number.isFinite(key.tick) ||
          key.tick <= last ||
          key.tick < 0 ||
          key.tick > clip.duration ||
          key.value.length !== 3 ||
          (key.before !== undefined && key.before.length !== 3)
        )
          throw Error("Motion key times must be ascending and within the clip: " + name);
        if (!["linear", "smooth", "step"].includes(key.interpolation))
          throw Error("Invalid motion interpolation: " + name);
        last = key.tick;
        for (const value of [...key.value,...(key.before??[])])
          visualNumber(value, entity, c.id, "bedrock", true, false, "clip");
        frames[String(key.tick / 20)] = {
          ...(key.before ? {pre:key.before} : key.interpolation === "step" && index > 0
            ? { pre: track.keys[index - 1].value }
            : {}),
          post: key.value,
          lerp_mode: key.interpolation === "smooth" ? "catmullrom" : "linear",
        };
      }
      bone[track.property] =
        track.keys.length === 1 && track.keys[0].tick === 0 && !track.keys[0].before ? track.keys[0].value : frames;
    }
    for (const cue of clip.cues)
      if (!Number.isFinite(cue.tick) || cue.tick < 0 || cue.tick > clip.duration)
        throw Error("Animation cue is outside the clip: " + name);
    assets[clipIdentifier(c, entity, name)] = {
      animation_length: clip.duration / 20,
      loop: clip.repeat === "loop" ? true : clip.repeat === "hold" ? "hold_on_last_frame" : false,
      ...(Object.keys(channels).length ? { bones: channels } : {}),
      motionCues: clip.cues,
    };
  }
  return assets;
}

export function bedrockMotionAssets(
  c: Config,
  entity: EntityPlan,
  assets: Record<string, AnimationAsset>,
  preAnimation?: string[],
) {
  function lower(value: unknown): unknown {
    if (typeof value === "function")
      return visualNumber(value as VisualNumber, entity, c.id, "bedrock", true, false, "clip");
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
