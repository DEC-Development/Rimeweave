import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { keyframes } from "../lib/compiler/entities/keyframes.mts";
import { sampleModel, type ModelRig, type ModelTrack } from "../sdk/entity-model.mts";

// Sample the exported Bedrock pack, including the actual parent hierarchy and timing.
export function striderPose(path: string) {
  const files = unzipSync(readFileSync(path));
  const json = (name: string) => JSON.parse(strFromU8(files["iron_strider_RP/" + name]));
  const geometry = json("models/entity/rw_warden.geo.json")["minecraft:geometry"][0];
  const animations = json("animations/rw_warden_motion.json").animations;
  const rig: ModelRig = { bones: geometry.bones, states: {} };
  for (const bone of rig.bones) {
    bone.rotation ??= [0, 0, 0];
    bone.cubes ??= [];
    for (const cube of bone.cubes) {
      cube.pivot ??= bone.pivot;
      cube.rotation ??= [0, 0, 0];
      cube.inflate ??= 0;
    }
  }
  for (const name of ["slash", "reverse", "cleave", "bind"]) {
    const clip = animations["animation.iron_strider.warden." + name];
    const tracks: ModelTrack[] = [];
    for (const bone of Object.keys(clip.bones)) {
      for (const channel of ["rotation", "position", "scale"] as const) {
        const data = clip.bones[bone][channel];
        if (data == null) continue;
        const frames = keyframes(data, name, channel);
        if (frames.some((k) => [...k.pre, ...k.post].some((v) => typeof v !== "number")))
          throw Error("Pose preview requires numeric transforms");
        tracks.push({ bone, channel, keys: frames as ModelTrack["keys"] });
      }
    }
    rig.states[name] = [
      { duration: clip.animation_length, loop: false, hold: false, weight: 1, tracks },
    ];
  }
  return (clip: string, tick: number) =>
    sampleModel(rig, { position: { x: 0, y: 0, z: 0 }, yaw: 0 }, clip, tick);
}
