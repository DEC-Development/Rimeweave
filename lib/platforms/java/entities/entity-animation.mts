import type { Config } from "../../../project/types.mts";
import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type {
  AnimationAttachment,
  AnimationEffect,
  VisualVector,
} from "../../../../sdk/entity-visuals.mts";
import {
  type AnimationAsset,
  type ModelBone,
  type VisualController,
  type VisualState,
  transitionCondition,
} from "../../../compiler/entities/visuals.mts";
import { legacyAnimationNumber } from "../../../compiler/entities/legacy-animation.mts";
import { clipIdentifier } from "../../../compiler/entities/motion.mts";
import { visualCondition, visualNumber } from "../../../compiler/entities/visual-condition.mts";
import type { ParticleAsset } from "../../../compiler/particles/assets.mts";

export const javaFloat = (value: number) => `${value}f`;
export const javaFloats = (values: readonly number[]) => values.map(javaFloat).join(",");
export const javaRotation = (value: VisualVector) =>
  [value[0], -value[1], -value[2]].map((n) => (n * Math.PI) / 180);
import { keyframes, type ChannelNumber, type ChannelVector } from "../../../compiler/entities/keyframes.mts";

/** Emit compiled clips and one independent animation clock per entity and controller. */
export function javaAnimation(
  c: Config,
  entity: EntityPlan,
  names: Map<string, number>,
  assets: Record<string, AnimationAsset>,
  controllers: VisualController[],
  particles: ParticleAsset[],
  bones: Map<string, ModelBone>,
  directClips: readonly string[] = [],
) {
  const client = entity.client!,
    frames: string[] = [],
    methods: string[] = [],
    clips = new Map<string, { name: string; duration: number; loop: boolean; cues: {time:number; effect:AnimationEffect}[] }>();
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
  function clipCues(asset: AnimationAsset, id: string) {
    const cues = (asset.motionCues ?? []).map(cue=>({time:cue.tick/20,effect:cue.effect}));
    if(asset.timeline && Object.keys(asset.timeline).length) throw Error("Imported command timeline requires a typed action callback: " + id);
    for (const [kind, table] of [["particle",asset.particle_effects],["sound",asset.sound_effects]] as const) {
      if (!table) continue;
      for (const [time, value] of Object.entries(table)) {
        const seconds=Number(time);
        if(!Number.isFinite(seconds)||seconds<0)throw Error("Invalid imported effect time: "+id);
        for(const entry of Array.isArray(value)?value:[value]) {
          if(!entry || typeof entry.effect!=="string")throw Error("Invalid imported animation effect: "+id);
          const mapping=client.effects?.[entry.effect];
          if(!mapping)throw Error("Declare imported animation effect alias "+entry.effect+" in client.effects: "+id);
          if((kind==="particle")!==("particle" in mapping))throw Error("Incorrect animation effect kind: "+entry.effect);
          cues.push({time:seconds,effect:{...mapping,locator:entry.locator??mapping.locator}});
        }
      }
    }
    return cues;
  }
  function clip(alias: string) {
    const id = clipIdentifier(c, entity, alias);
    const cached = clips.get(id);
    if (cached) return cached;
    const asset = assets[id];
    if (!asset) throw Error("Missing Java animation clip or unsupported native controller: " + id);
    const clipEffects = clipCues(asset,id);
    if (asset.loop !== undefined && ![true, false, "hold_on_last_frame"].includes(asset.loop))
      throw Error("Unsupported animation loop mode: " + id);
    const tracks: string[] = [],
      name = "clip" + clips.size;
    const motion = client.clips?.[alias];
    let lastKey = Math.max(0, ...clipEffects.map(cue => cue.time));
    for (const [bone, channels] of Object.entries(asset.bones ?? {})) {
      if (!names.has(bone)) throw Error("Unknown animated bone: " + bone + " in " + id);
      // Bedrock local rotation angles already match ModelPart's XYZ angles. Direct
      // playback and solver-generated tracks use the framework's model axes instead.
      const direct = directClips.includes(alias);
      const modelAxes = direct || motion?.drivenChains?.some(chain => chain.includes(bone)) ||
        motion?.tracks.some(track => track.bone === bone && (track.trail || track.worldYaw));
      for (const [channel, value] of Object.entries(channels)) {
        if (!["rotation", "position", "scale"].includes(channel))
          throw Error("Unsupported animation channel: " + channel);
        const keys = keyframes(value, id, channel);
        if (!keys.length) continue;
        lastKey = Math.max(lastKey, keys.at(-1)!.time);
        const convert = (value: ChannelNumber, axis: number): string => {
          const expression = typeof value === "string"
            ? legacyAnimationNumber(value, entity, c.id, `part${names.get(bone)}`, channel, axis, bones)
            : visualNumber(value, entity, c.id, "java", true, false, "clip");
          if (channel === "rotation") return `finiteVisual(Math.toRadians(${modelAxes && axis !== 0 ? "-" : ""}(${expression})))`;
          if (channel === "position") return `finiteVisual(${axis === 1 ? "-" : ""}(${expression}))`;
          return `finiteVisual((${expression})-1d)`;
        };
        const numeric = keys.every(key => [...key.pre,...key.post].every(value=>typeof value==="number"));
        const field = "FRAMES_" + frames.length;
        if (numeric) {
          const convertVector = (v: ChannelVector) => {
            const values = v as VisualVector;
            if (channel === "rotation") return modelAxes ? javaRotation(values) : values.map(n => n * Math.PI / 180);
            return channel === "position" ? [values[0],-values[1],values[2]] : values.map(n=>n-1);
          };
          const data=javaFloats(keys.flatMap(key=>[key.time,...convertVector(key.pre),...convertVector(key.post),key.mode]));
          // A large boss can have thousands of keys; separate the literal initialization
          // from the class initializer so javac never puts all tracks in a single method.
          frames.push(`private static final float[] ${field}=init_${field}();private static float[] init_${field}(){return new float[]{${data}};}`);
        } else {
          const values = keys.flatMap(key=>[javaFloat(key.time),...key.pre.map(convert),...key.post.map(convert),javaFloat(key.mode)]);
          // The model owns its scratch buffer; evaluate each expression once per frame.
          frames.push(`private final float[] ${field}=new float[${values.length}];`);
          tracks.push(values.map((value,i)=>`${field}[${i}]=${value};`).join(""));
        }
        const last = keys.at(-1)!;
        const wrap = !direct && asset.loop === true && keys.length >= 3 && keys[0].time === 0 &&
          last.time === asset.animation_length && keys[0].post.every((v, i) => v === last.pre[i]);
        tracks.push(`apply(part${names.get(bone)},${field},time,weight,${channel === "rotation" ? 0 : channel === "position" ? 1 : 2},${wrap});`);
      }
    }
    // A rounded final timestamp can extend past the authored loop boundary.
    const duration = asset.animation_length ?? lastKey;
    if (!Number.isFinite(duration) || duration < 0)
      throw Error("Invalid animation duration: " + id);
    const time =
      asset.loop === true && duration > 0
        ? `elapsed%${javaFloat(duration)}`
        : `Math.min(elapsed,${javaFloat(duration)})`;
    methods.push(
      `private void ${name}(T entity,float elapsed,float weight,boolean moving,String behaviorState,float speed,float visualAge){if(weight<=0)return;${asset.loop !== true && asset.loop !== "hold_on_last_frame" && duration > 0 ? `if(elapsed>${javaFloat(duration)})return;` : ""}float time=${time};boolean finished=elapsed>=${javaFloat(duration)},anyFinished=finished;elapsed=time;${tracks.join("\n")}}`,
    );
    const result = { name, duration, loop: asset.loop===true, cues:clipEffects };
    clips.set(id, result);
    return result;
  }
  const legacy = (client.animate ?? [])
    .flatMap((value) => Object.entries(typeof value === "string" ? { [value]: "1" } : value))
    .map(([alias, weight]) => {
      const parsed = Number(weight);
      const expression = Number.isFinite(parsed)
        ? javaFloat(parsed)
        : ["query.modified_move_speed", "q.modified_move_speed"].includes(weight)
          ? "speed"
          : ["query.is_moving", "q.is_moving"].includes(weight)
            ? "(moving?1f:0f)"
            : ["query.is_on_ground", "q.is_on_ground"].includes(weight)
              ? "(entity.onGround()?1f:0f)"
              : undefined;
      if (!expression) throw Error("Unsupported imported animation weight: " + weight);
      return `${clip(alias).name}(entity,ageInTicks/20f,${expression},moving,behaviorState,speed,visualAge);`;
    });
  // Every invocation has its own clock, including a controller reused by two parent states.
  const graphNames = new Map(controllers.map((controller,index) => [controller.name,"graph"+index]));
  const clipPlayers = new Map<string,string>();
  const args = "entity,moving,behaviorState,speed,visualAge";
  const signature = "T entity,boolean moving,String behaviorState,float speed,float visualAge";
  function player(alias: string): string {
    const graph = graphNames.get(alias);
    if (graph && controllers.some(controller=>controller.name===alias&&controller.nested)) return graph;
    const existing = clipPlayers.get(alias);
    if (existing) return existing;
    const definition = clip(alias), name = "graphClip" + clipPlayers.size;
    clipPlayers.set(alias,name);
    methods.push(`private void ${name}(${signature},GraphNode node,float weight,boolean effects){
      float elapsed=Math.max(0,visualAge-node.since);
      ${definition.name}(entity,elapsed,weight,moving,behaviorState,speed,visualAge);
      ${definition.cues.map(cue=>`if(effects&&crossed(node.lastElapsed,elapsed,${javaFloat(cue.time)},${definition.loop?javaFloat(definition.duration):"0f"}))pending.add(${literal(cue.effect)});`).join("")}
      node.lastElapsed=elapsed;node.end=node.since+${javaFloat(definition.duration)};}`);
    return name;
  }
  function posePlayback(state: VisualState) {
    return (state.play??[]).map((value,index)=>{
      const play=typeof value==="string"?{clip:value}:value;
      const condition=visualCondition(play.when,entity,c.id,"java");
      const weight=visualNumber(play.weight??1,entity,c.id,"java",true,true);
      return `{float localWeight=${condition}?${weight}:0f;
        if(localWeight>0){GraphNode child=state.children.computeIfAbsent(${index},ignored->new GraphNode(state.firstFrame?state.since:visualAge,state.firstFrame?state.lastElapsed:-1));${player(play.clip)}(${args},child,weight*localWeight,effects);state.include(child);}
        else state.children.remove(${index});}`;
    }).join("\n");
  }
  for (const controller of controllers) {
    const name=graphNames.get(controller.name)!;
    const transitions:string[]=[],poses:string[]=[],blends:string[]=[];
    for(const [stateName,state] of Object.entries(controller.states)) {
      const key=JSON.stringify(stateName);
      blends.push(`case ${key}->${javaFloat((state.blendTicks??0)/20)};`);
      transitions.push(`case ${key}->{${state.transitions.map(transition=>`if(${transitionCondition(transition,entity,c.id,"java")})return ${JSON.stringify(transition.to)};`).join("")}}`);
      const effectsCode=[
        ...(state.effects??[]).map(effect=>`if(state.lastElapsed<0)pending.add(${literal(effect)});`),
        ...(state.cues??[]).map(cue=>`if(crossed(state.lastElapsed,elapsed,${javaFloat(cue.tick/20)},0f))pending.add(${literal(cue.effect)});`),
        ...(state.attachments??[]).map(value=>`activeAttachments.add(${attached(value)});`)
      ].join("");
      poses.push(`case ${key}->{${posePlayback(state)}if(effects){${effectsCode}}}`);
    }
    const syncedTicks = controller.channel
      ? `actionAge.applyAsLong(entity,${JSON.stringify(controller.channel)})`
      : controller.behavior ? "behaviorAge.applyAsLong(entity)" : undefined;
    methods.push(`private String ${name}Next(${signature},GraphState state,float elapsed){boolean finished=(state.flags&1)!=0,anyFinished=(state.flags&2)!=0;switch(state.name){${transitions.join("")}default->{}}return state.name;}
      private void ${name}Pose(${signature},GraphState state,float weight,boolean effects){
        float elapsed=Math.max(0,visualAge-state.since);boolean finished=(state.flags&1)!=0,anyFinished=(state.flags&2)!=0;
        state.allEnd=Float.NEGATIVE_INFINITY;state.anyEnd=Float.POSITIVE_INFINITY;
        switch(state.name){${poses.join("")}default->{}}state.lastElapsed=elapsed;state.firstFrame=false;
      }
      private void ${name}(${signature},GraphNode node,float weight,boolean effects){
        if(node.current==null)node.current=new GraphState(${JSON.stringify(controller.initial)},node.since);
        GraphState current=node.current;
        float elapsed=Math.max(0,visualAge-current.since);
        if(!current.firstFrame)current.flags=(visualAge>=current.allEnd?1:0)|(visualAge>=current.anyEnd?2:0);
        String next=${name}Next(${args},current,elapsed);
        ${syncedTicks ? `long ticks=${syncedTicks},started=entity.level().getGameTime()-ticks;` : ""}
        if(!next.equals(current.name)${syncedTicks ? "||node.started!=started" : ""}){
          node.previous=current;
          node.fade=switch(current.name){${blends.join("")}default->0f;};
          ${syncedTicks ? "node.started=started;" : ""}
          float stateAge=${syncedTicks ? "Math.min(ticks,10000000L)/20f" : "0f"};
          current=node.current=new GraphState(next,visualAge-stateAge);
          elapsed=stateAge;
          if(stateAge>0.1f)current.lastElapsed=stateAge-0.1f;
        }
        float progress=node.fade<=0?1:Math.min(1,elapsed/node.fade);
        if(node.previous!=null&&progress<1)${name}Pose(${args},node.previous,weight*(1-progress),false);
        else node.previous=null;
        ${name}Pose(${args},current,weight*progress,effects);
      }`);
  }
  const roots=controllers.filter(controller=>!controller.nested);
  const rootPlays=roots.map((controller,index)=>`${graphNames.get(controller.name)}(${args},roots[${index}],1f,true);`);
  if(directClips.length) {
    const cases=directClips.map(name=>`case ${JSON.stringify(name)}->${clip(name).name}(entity,elapsed,1f,moving,null,speed,visualAge);`).join("");
    methods.push(`private void direct(String name,T entity,float elapsed,float speed,float visualAge){boolean moving=speed>0.01f;switch(name){${cases}default->{}}}`);
  }
  return {
    effects,
    attachments,
    source: `${frames.join("\n")}
  private static final class GraphState {
    final String name;final float since;float lastElapsed=-1,allEnd,anyEnd;int flags;boolean firstFrame=true;
    final java.util.Map<Integer,GraphNode> children=new java.util.HashMap<>();
    GraphState(String name,float since){this.name=name;this.since=since;}
    // Keep completion times so transitions can test this frame before applying a pose.
    void include(GraphNode child){
      allEnd=Math.max(allEnd,child.current==null?child.end:child.current.allEnd);
      anyEnd=Math.min(anyEnd,child.current==null?child.end:child.current.anyEnd);
    }
  }
  private static final class GraphNode {final float since;float lastElapsed,fade,end;long started=Long.MIN_VALUE;GraphState current,previous;GraphNode(float since){this(since,-1);}GraphNode(float since,float lastElapsed){this.since=since;this.lastElapsed=lastElapsed;}}
  private final java.util.WeakHashMap<T,GraphNode[]> clocksByEntity=new java.util.WeakHashMap<>();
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
    ${roots.length?`GraphNode[] roots=clocksByEntity.computeIfAbsent(entity,ignored->new GraphNode[]{${roots.map(()=> "new GraphNode(visualAge)").join(",")}}); ${rootPlays.join("\n")}`:""}
  }
  ${methods.join("\n")}
  private static net.minecraft.world.entity.LivingEntity visualTarget(net.minecraft.world.entity.LivingEntity entity){return entity instanceof net.minecraft.world.entity.Mob mob?mob.getTarget():null;}
  private static double visualTargetAngle(net.minecraft.world.entity.LivingEntity entity,boolean pitch){var target=visualTarget(entity);if(target==null)return 0;double dx=target.getX()-entity.getX(),dz=target.getZ()-entity.getZ(),dy=target.getEyeY()-entity.getEyeY();return pitch?-Math.toDegrees(Math.atan2(dy,Math.hypot(dx,dz))):net.minecraft.util.Mth.wrapDegrees(Math.toDegrees(Math.atan2(-dx,dz))-entity.yBodyRot);}
  private static boolean crossed(float previous,float elapsed,float cue,float period){if(elapsed<cue)return false;if(period<=0)return previous<cue;return Math.floor((elapsed-cue)/period)>Math.floor((previous-cue)/period);}
  private static float interpolate(float[] frames,int a,int b,int axis,float t,boolean wrap){
    float left=frames[a+4+axis],right=frames[b+1+axis];int mode=(int)frames[b+7];if(mode==2)return left;if(mode!=1)return left+(right-left)*t;
    // A closed curve repeats the first key at its end. Skip that duplicate for both tangents.
    int prev=a>0?a-8:wrap?frames.length-16:a,next=b+8<frames.length?b+8:wrap?8:b;
    float p0=frames[prev+4+axis],p3=frames[next+1+axis];
    return 0.5f*((2*left)+(-p0+right)*t+(2*p0-5*left+4*right-p3)*t*t+(-p0+3*left-3*right+p3)*t*t*t);
  }
  private static void apply(ModelPart part,float[] frames,float time,float weight,int channel,boolean wrap){int a=0;while(a+8<frames.length&&time>=frames[a+8])a+=8;int b=a+8<frames.length?a+8:a;float x,y,z;
    if(time<frames[0]){x=frames[1];y=frames[2];z=frames[3];}else if(a==b){x=frames[a+4];y=frames[a+5];z=frames[a+6];}else{float t=Math.max(0,Math.min(1,(time-frames[a])/(frames[b]-frames[a])));x=interpolate(frames,a,b,0,t,wrap);y=interpolate(frames,a,b,1,t,wrap);z=interpolate(frames,a,b,2,t,wrap);}
    x*=weight;y*=weight;z*=weight;if(channel==0){part.xRot+=x;part.yRot+=y;part.zRot+=z;}else if(channel==1){part.x+=x;part.y+=y;part.z+=z;}else{part.xScale+=x;part.yScale+=y;part.zScale+=z;}
  }`,
  };
}
