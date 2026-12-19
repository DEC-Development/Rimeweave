import type { Config } from "../../project/types.mts";
import type { EntityPlan } from "../../../sdk/entity-plan.mts";
import type {
  AnimationAttachment,
  AnimationEffect,
  AnimationPose,
  VisualVector,
} from "../../../sdk/entity-visuals.mts";
import {
  type AnimationAsset,
  type VisualController,
  type VisualState,
  transitionCondition,
  vector,
} from "../../compiler/entities/visuals.mts";
import { visualCondition, visualNumber } from "../../compiler/entities/visual-condition.mts";
import type { ParticleAsset } from "../../compiler/particles/assets.mts";

export const javaFloat = (value: number) => `${value}f`;
export const javaFloats = (values: readonly number[]) => values.map(javaFloat).join(",");
export const javaRotation = (value: VisualVector) =>
  [-value[0], value[1], -value[2]].map((n) => (n * Math.PI) / 180);
type Keyframe = { time: number; pre: VisualVector; post: VisualVector; mode: number };
function keyframes(value: unknown, clip: string): Keyframe[] {
  const asVector = (input: unknown) => {
    if (!vector(input, 3)) throw Error("Non-numeric animation keyframe in " + clip);
    return input as unknown as VisualVector;
  };
  if (vector(value, 3)) {
    const v = asVector(value);
    return [{ time: 0, pre: v, post: v, mode: 0 }];
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid animation channel: " + clip);
  return Object.entries(value)
    .map(([time, frame]) => {
      const t = Number(time);
      if (!Number.isFinite(t) || t < 0) throw Error("Invalid animation keyframe time: " + time);
      if (vector(frame, 3)) {
        const v = asVector(frame);
        return { time: t, pre: v, post: v, mode: 0 };
      }
      const data = frame as { pre?: unknown; post?: unknown; lerp_mode?: string };
      if (!data || ![undefined, "linear", "catmullrom", "step"].includes(data.lerp_mode))
        throw Error("Unsupported keyframe interpolation: " + clip);
      const pre = asVector(data.pre ?? data.post),
        post = asVector(data.post ?? data.pre);
      return {
        time: t,
        pre,
        post,
        mode: data.lerp_mode === "catmullrom" ? 1 : data.lerp_mode === "step" ? 2 : 0,
      };
    })
    .sort((a, b) => a.time - b.time);
}

/** Emit compiled clips and one independent animation clock per entity and controller. */
export function javaAnimation(
  c: Config,
  entity: EntityPlan,
  names: Map<string, number>,
  assets: Record<string, AnimationAsset>,
  controllers: VisualController[],
  particles: ParticleAsset[],
) {
  const client = entity.client!,
    frames: string[] = [],
    methods: string[] = [],
    clips = new Map<string, { name: string; duration: number }>();
  const effects: AnimationEffect[] = [];
  const attachments: AnimationAttachment[] = [];
  const attachmentFields: string[] = [];
  function attached(value: AnimationAttachment) {
    const particle = particles.find((p) => p.id === value.particle);
    if (!particle?.steady)
      throw Error("Attached particle requires a registered steady emitter: " + value.particle);
    if (value.space === "local" && particle.collision)
      throw Error("Local-space attached particles cannot use world collision: " + value.particle);
    const index = attachments.length;
    attachments.push(value);
    const field = "ATTACHMENT_" + index;
    attachmentFields.push(
      `private static final AttachedCue ${field}=new AttachedCue(${index},${JSON.stringify(value.particle)},${JSON.stringify(value.locator)},${value.space === "local"});`,
    );
    return field;
  }
  const literal = (effect: AnimationEffect) => {
    if (!("particle" in effect) && !/^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(effect.sound))
      throw Error("Invalid Java sound: " + effect.sound);
    if ("particle" in effect && !particles.some((p) => p.id === effect.particle))
      throw Error("Animation requires a registered Java particle: " + effect.particle);
    effects.push(effect);
    return `new Cue(${"particle" in effect ? JSON.stringify(effect.particle) : "null"},${"sound" in effect ? JSON.stringify(effect.sound) : "null"},${effect.locator ? JSON.stringify(effect.locator) : "null"})`;
  };
  function clip(alias: string) {
    const id = client.animations?.[alias] ?? alias;
    const cached = clips.get(id);
    if (cached) return cached;
    const asset = assets[id];
    if (!asset) throw Error("Missing Java animation clip or unsupported native controller: " + id);
    if (asset.timeline || asset.particle_effects || asset.sound_effects)
      throw Error("Use animation state effects/cues for cross-platform animation events: " + id);
    if (asset.loop !== undefined && ![true, false, "hold_on_last_frame"].includes(asset.loop))
      throw Error("Unsupported animation loop mode: " + id);
    const tracks: string[] = [],
      name = "clip" + clips.size;
    let duration = asset.animation_length ?? 0;
    if (!Number.isFinite(duration) || duration < 0)
      throw Error("Invalid animation duration: " + id);
    for (const [bone, channels] of Object.entries(asset.bones ?? {})) {
      if (!names.has(bone)) throw Error("Unknown animated bone: " + bone);
      for (const [channel, value] of Object.entries(channels)) {
        if (!["rotation", "position", "scale"].includes(channel))
          throw Error("Unsupported animation channel: " + channel);
        const keys = keyframes(value, id);
        if (!keys.length) continue;
        duration = Math.max(duration, keys.at(-1)!.time);
        const convert = (v: VisualVector) =>
          channel === "rotation"
            ? javaRotation(v)
            : channel === "position"
              ? [v[0], -v[1], v[2]]
              : v.map((n) => n - 1);
        const field = "FRAMES_" + frames.length;
        frames.push(
          `private static final float[] ${field}={${javaFloats(keys.flatMap((key) => [key.time, ...convert(key.pre), ...convert(key.post), key.mode]))}};`,
        );
        tracks.push(
          `apply(part${names.get(bone)},${field},time,weight,${channel === "rotation" ? 0 : channel === "position" ? 1 : 2});`,
        );
      }
    }
    const time =
      asset.loop === true && duration > 0
        ? `elapsed%${javaFloat(duration)}`
        : `Math.min(elapsed,${javaFloat(duration)})`;
    methods.push(
      `private void ${name}(float elapsed,float weight){if(weight<=0)return;${asset.loop !== true && asset.loop !== "hold_on_last_frame" && duration > 0 ? `if(elapsed>${javaFloat(duration)})return;` : ""}float time=${time};${tracks.join("\n")}}`,
    );
    const result = { name, duration };
    clips.set(id, result);
    return result;
  }
  const legacy = (client.animate ?? [])
    .flatMap((value) => Object.entries(typeof value === "string" ? { [value]: "1" } : value))
    .map(([alias, weight]) => {
      const parsed = Number(weight);
      const expression = Number.isFinite(parsed)
        ? javaFloat(parsed)
        : ["query.modified_move_speed", "query.is_moving", "q.is_moving"].includes(weight)
          ? "Math.min(1f,limbSwingAmount)"
          : ["query.is_on_ground", "q.is_on_ground"].includes(weight)
            ? "(entity.onGround()?1f:0f)"
            : undefined;
      if (!expression) throw Error("Unsupported imported animation weight: " + weight);
      return `${clip(alias).name}(ageInTicks/20f,${expression});`;
    });
  function poseDuration(state: AnimationPose) {
    return Math.max(
      0,
      ...(state.play ?? []).map(
        (value) => clip(typeof value === "string" ? value : value.clip).duration,
      ),
      ...(state.cues ?? []).map((cue) => cue.tick / 20),
    );
  }
  function poseCode(state: AnimationPose) {
    return (state.play ?? [])
      .map((value) => {
        const playback = typeof value === "string" ? { clip: value } : value;
        const condition = visualCondition(playback.when, entity, c.id, "java");
        return `if(${condition})${clip(playback.clip).name}(elapsed,weight*${visualNumber(playback.weight ?? 1, entity, c.id, "java", true, true)});`;
      })
      .join("\n");
  }
  function switchCases(
    controller: VisualController,
    fn: (state: VisualState, name: string) => string,
  ) {
    return Object.entries(controller.states)
      .map(([name, state]) => `case ${JSON.stringify(name)} -> ${fn(state, name)}`)
      .join("\n");
  }
  const updates = controllers.map((controller, index) => {
    const duration = `duration${index}`,
      blend = `blend${index}`,
      apply = `pose${index}`,
      transitions = `transition${index}`,
      cues = `cues${index}`;
    methods.push(
      `private float ${duration}(String state){return switch(state){${switchCases(controller, (state) => javaFloat(poseDuration(state)) + ";")}default->0f;};}`,
    );
    methods.push(
      `private float ${blend}(String state){return switch(state){${switchCases(controller, (state) => javaFloat(state.blendTicks ?? 0) + ";")}default->0f;};}`,
    );
    methods.push(
      `private void ${apply}(T entity,String state,float elapsed,float weight,boolean moving,String behaviorState,float speed,float visualAge){boolean finished=elapsed>=${duration}(state);switch(state){${switchCases(controller, (state) => `{${poseCode(state)}}`)}default->{}}}`,
    );
    methods.push(
      `private String ${transitions}(T entity,String state,float elapsed,boolean moving,String behaviorState,float speed,float visualAge){boolean finished=elapsed>=${duration}(state);switch(state){${switchCases(controller, (state) => `{${state.transitions.map((transition) => `if(${transitionCondition(transition, entity, c.id, "java")})return ${JSON.stringify(transition.to)};`).join("\n")}}`)}default->{}}return state;}`,
    );
    methods.push(
      `private void ${cues}(Clock clock,float elapsed){switch(clock.state){${switchCases(controller, (state) => `{${(state.effects ?? []).map((effect) => `if(clock.lastElapsed<0)pending.add(${literal(effect)});`).join("\n")}${(state.cues ?? []).map((cue) => `if(clock.lastElapsed<${javaFloat(cue.tick / 20)}&&elapsed>=${javaFloat(cue.tick / 20)})pending.add(${literal(cue.effect)});`).join("\n")}${(state.attachments ?? []).map((value) => `activeAttachments.add(${attached(value)});`).join("\n")}}`)}default->{}}clock.lastElapsed=elapsed;}`,
    );
    return `{Clock clock=clocks[${index}];float elapsed=Math.max(0,(ageInTicks-clock.since)/20f);String next=${transitions}(entity,clock.state,elapsed,moving,behaviorState,speed,visualAge);
      if(!next.equals(clock.state)){clock.previous=clock.state;clock.previousSince=clock.since;clock.fade=${blend}(clock.state);clock.state=next;${controller.channel ? `float stateAge=Math.min(actionAge.applyAsLong(entity,${JSON.stringify(controller.channel)}),10000000L);clock.since=ageInTicks-stateAge;elapsed=stateAge/20f;clock.lastElapsed=elapsed>0.1f?elapsed-0.1f:-1;` : controller.behavior ? "float stateAge=Math.min(behaviorAge.applyAsLong(entity),10000000L);clock.since=ageInTicks-stateAge;elapsed=stateAge/20f;clock.lastElapsed=elapsed>0.1f?elapsed-0.1f:-1;" : "clock.since=ageInTicks;clock.lastElapsed=-1;elapsed=0;"}}
      float progress=clock.fade<=0?1:Math.min(1,(ageInTicks-clock.since)/clock.fade);
      if(clock.previous!=null&&progress<1)${apply}(entity,clock.previous,Math.max(0,(ageInTicks-clock.previousSince)/20f),1-progress,moving,behaviorState,speed,visualAge);else clock.previous=null;
      ${apply}(entity,clock.state,elapsed,progress,moving,behaviorState,speed,visualAge);${cues}(clock,elapsed);}`;
  });
  return {
    effects,
    attachments,
    source: `${frames.join("\n")}
  private static final class Clock {String state,previous;float since,previousSince,fade,lastElapsed=-1;Clock(String state,float since){this.state=state;this.since=since;}}
  private final java.util.WeakHashMap<T,Clock[]> clocksByEntity=new java.util.WeakHashMap<>();
  private record Cue(String particle,String sound,String locator){}
  ${
    attachments.length
      ? `private record AttachedCue(int id,String particle,String locator,boolean local){}
  ${attachmentFields.join("\n")}
  private final java.util.List<AttachedCue> activeAttachments=new java.util.ArrayList<>();`
      : ""
  }
  private final java.util.List<Cue> pending=new java.util.ArrayList<>();
  private void animate(T entity,float limbSwingAmount,float ageInTicks){
    pending.clear();${attachments.length ? "activeAttachments.clear();" : ""}boolean moving=limbSwingAmount>0.01f;String behaviorState=behavior.apply(entity);float speed=Math.max(0,Math.min(1,limbSwingAmount)),visualAge=ageInTicks/20f;
    ${legacy.join("\n")}
    ${controllers.length ? `Clock[] clocks=clocksByEntity.computeIfAbsent(entity,ignored->new Clock[]{${controllers.map((controller) => `new Clock(${JSON.stringify(controller.initial)},ageInTicks)`).join(",")}});${updates.join("\n")}` : ""}
  }
  ${methods.join("\n")}
  private static float interpolate(float[] frames,int a,int b,int axis,float t){
    float left=frames[a+4+axis],right=frames[b+1+axis];int mode=(int)frames[b+7];if(mode==2)return left;if(mode!=1)return left+(right-left)*t;
    float p0=a>=8?frames[a-8+4+axis]:left,p3=b+8<frames.length?frames[b+8+1+axis]:right;
    return 0.5f*((2*left)+(-p0+right)*t+(2*p0-5*left+4*right-p3)*t*t+(-p0+3*left-3*right+p3)*t*t*t);
  }
  private static void apply(ModelPart part,float[] frames,float time,float weight,int channel){int a=0;while(a+8<frames.length&&time>=frames[a+8])a+=8;int b=a+8<frames.length?a+8:a;float x,y,z;
    if(time<frames[0]){x=frames[1];y=frames[2];z=frames[3];}else if(a==b){x=frames[a+4];y=frames[a+5];z=frames[a+6];}else{float t=Math.max(0,Math.min(1,(time-frames[a])/(frames[b]-frames[a])));x=interpolate(frames,a,b,0,t);y=interpolate(frames,a,b,1,t);z=interpolate(frames,a,b,2,t);}
    x*=weight;y*=weight;z*=weight;if(channel==0){part.xRot+=x;part.yRot+=y;part.zRot+=z;}else if(channel==1){part.x+=x;part.y+=y;part.z+=z;}else{part.xScale+=x;part.yScale+=y;part.zScale+=z;}
  }`,
  };
}
