import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type { ModelRig, ModelTrack } from "../../../sdk/entity-model.mts";
import type { VisualVector } from "../../../sdk/entity-visuals.mts";
import type { Config } from "../../project/types.mts";
import { clipIdentifier } from "./motion.mts";
import { clockSampler } from "./visual-condition.mts";
import { keyframes } from "./keyframes.mts";
import { loadVisuals, vector, zero } from "./visuals.mts";

/** Emit only selected cubes and their ancestor transforms. Never serialize client-side functions. */
export function compileModelRigs(c: Config, entities: EntityPlan[]) {
  const result: Record<string,ModelRig> = Object.create(null);
  for (const entity of entities) {
    const client = entity.client;
    const live = client?.clips?.rw_ik?.drivenChains && client.clips.rw_ik;
    if (!client || (!client.hitboxes && !live)) continue;
    const fail = (why: string): never => { throw Error("Model hitboxes for " + entity.id + ": " + why); };
    if (c.mode !== "runtime") fail("require runtime mode");
    if (client.controller || client.animate?.length || client.importFrom || entity.parallelActions)
      fail("require main action playback without independent client controllers");
    const { bones, animations, locators } = loadVisuals(c,entity);
    const selected = new Set(client.hitboxes);
    if (client.hitboxes && (!selected.size || selected.size !== client.hitboxes.length)) fail("expected unique bone names");
    const required = new Set<string>(), visiting = new Set<string>();
    function include(name:string) {
      if (required.has(name)) return;
      if (visiting.has(name)) fail("cyclic parent of " + name);
      visiting.add(name);
      const bone=bones.get(name) ?? fail("unknown bone " + name);
      if (bone.parent) include(bone.parent);
      visiting.delete(name);
      required.add(name);
    }
    for (const name of selected) include(name);
    for(const track of live?.tracks??[]) include(track.bone);
    function triple(value: unknown, label: string): VisualVector {
      if (!vector(value,3)) return fail("expected a numeric vector for " + label);
      return [value[0],value[1],value[2]];
    }
    const rig: ModelRig = {
      bones: Array.from(required, name => {
        const bone=bones.get(name)!, pivot=bone.pivot??zero;
        const cubes = selected.has(name) ? bone.cubes??[] : [];
        return {
          name,parent:bone.parent,pivot,rotation:triple(bone.rotation??zero,name),
          cubes:cubes.map(cube => {
            const size=triple(cube.size,name), inflate=cube.inflate??0;
            if(!Number.isFinite(inflate)||size.some(side=>side<0 || side+2*inflate<0)) fail("invalid cube on " + name);
            return {pivot:triple(cube.pivot??pivot,name),rotation:triple(cube.rotation??zero,name),
              origin:triple(cube.origin,name),size,inflate};
          }),
        };
      }),
      locators: Object.fromEntries(
        Array.from(locators)
          .filter(([, locator]) => required.has(locator.bone))
          .map(([name, { bone, offset }]) => [name, { bone, offset }]),
      ),
      states: Object.create(null),
    };
    for (const [state, action] of Object.entries(entity.stateMachine?.states??{})) {
      if (action.animation?.blendTicks) fail("cannot reproduce client cross-fades on " + state);
      rig.states[state]=(action.animation?.play??[]).filter(value=>!live || value!=="rw_ik").map(value => {
        const play=typeof value==="string"?{clip:value}:value;
        const id=clipIdentifier(c,entity,play.clip);
        const asset=animations[id] ?? fail("expected a clip for " + id);
        const weight=play.weight??1;
        if (play.when || typeof weight!=="number") return fail("expected constant playback for " + id);
        const tracks: ModelTrack[]=[];
        let duration=asset.animation_length??0;
        if (!Number.isFinite(duration) || duration<0 || ![undefined,false,true,"hold_on_last_frame"].includes(asset.loop))
          fail("invalid duration or repeat for " + id);
        for (const [bone,channels] of Object.entries(asset.bones??{})) {
          for (const [channel,data] of Object.entries(channels)) {
            if (channel!=="rotation" && channel!=="position" && channel!=="scale") return fail("unsupported track " + channel);
            const frames=keyframes(data,id,channel);
            if (!frames.length) continue;
            duration=Math.max(duration,frames.at(-1)!.time);
            if (!required.has(bone)) continue;
            const label=id+"."+bone+"."+channel;
            // Bake procedural tracks at the server tick rate, keeping scripts out of the rig.
            if (frames.length === 1 && frames[0].time === 0 && frames[0].post.some(value => typeof value === "function")) {
              if (duration > 300) fail("procedural hitbox clip exceeds 6000 ticks: " + label);
              const [x,y,z] = frames[0].post.map(value =>
                typeof value === "string" ? fail("expected TS motion: " + label) : clockSampler(value));
              const keys = Array.from({length: Math.ceil(duration * 20) + 1}, (_, tick) => {
                const time = Math.min(duration, tick / 20);
                const point = triple([x(time), y(time), z(time)], label);
                return { time, mode: 0, pre: point, post: point };
              });
              tracks.push({bone, channel, keys});
              continue;
            }
            const keys=frames.map(({time,pre,post,mode})=>({time,mode,pre:triple(pre,label),post:triple(post,label)}));
            tracks.push({bone,channel,keys});
          }
        }
        return {duration,weight,loop:asset.loop===true,hold:asset.loop==="hold_on_last_frame",tracks};
      });
    }
    result[entity.id]=rig;
  }
  return result;
}
