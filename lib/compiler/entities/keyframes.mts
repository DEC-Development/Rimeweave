import type { VisualNumber } from "../../../sdk/entity-visuals.mts";

export type ChannelNumber = VisualNumber | string;
export type ChannelVector = readonly [ChannelNumber, ChannelNumber, ChannelNumber];
type Keyframe = { time: number; pre: ChannelVector; post: ChannelVector; mode: number };
function isChannelNumber(value: unknown): value is ChannelNumber {
  return typeof value === "function" || typeof value === "string" || typeof value === "number" && Number.isFinite(value);
}
export function keyframes(value: unknown, clip: string, channel: string): Keyframe[] {
  function asVector(input: unknown): ChannelVector {
    if (channel === "scale" && isChannelNumber(input)) return [input,input,input];
    if (!Array.isArray(input) || input.length !== 3 || !input.every(isChannelNumber))
      throw Error("Invalid animation keyframe in " + clip);
    return input as unknown as ChannelVector;
  }
  if (Array.isArray(value) || isChannelNumber(value)) {
    const v = asVector(value);
    return [{ time: 0, pre: v, post: v, mode: 0 }];
  }
  if (!value || typeof value !== "object") throw Error("Invalid animation channel: " + clip);
  return Object.entries(value).map(([time, frame]) => {
    const t = Number(time);
    if (!Number.isFinite(t) || t < 0) throw Error("Invalid animation keyframe time: " + time);
    if (Array.isArray(frame) || isChannelNumber(frame)) {
      const v = asVector(frame);
      return { time: t, pre: v, post: v, mode: 0 };
    }
    const data = frame as { pre?: unknown; post?: unknown; lerp_mode?: string };
    if (!data || ![undefined, "linear", "catmullrom", "step"].includes(data.lerp_mode))
      throw Error("Unsupported keyframe interpolation: " + clip);
    const pre = asVector(data.pre ?? data.post), post = asVector(data.post ?? data.pre);
    return { time: t, pre, post, mode: data.lerp_mode === "catmullrom" ? 1 : data.lerp_mode === "step" ? 2 : 0 };
  }).sort((a,b)=>a.time-b.time);
}
