import { vec, type Vector3, type Dimension, type RaycastHit } from "./game.mts";
import { intersect, type SpatialRay } from "./spatial.mts";
import type { Entity } from "./runtime.d.mts";
import type { VisualVector as Triple } from "./entity-visuals.mts";

export interface ModelCube {
  readonly center: Vector3;
  readonly corners: readonly Vector3[];
}
export interface ModelPart {
  readonly position: Vector3;
  readonly cubes: readonly ModelCube[];
}
export interface ModelHit extends RaycastHit {
  readonly bone: string;
  readonly cubeIndex: number;
}
export interface EntityModel {
  readonly state?: string;
  readonly tick: number;
  readonly parts: ReadonlyMap<string, ModelPart>;
  bone(name: string): ModelPart | undefined;
  /** World position of a locator on a sampled bone at this animation frame. */
  locator(name: string): Vector3 | undefined;
  raycast(ray: SpatialRay, dimension?: Pick<Dimension, "raycastBlock">): ModelHit | undefined;
}

type Pivot = { pivot: Triple; rotation: Triple };
type Key = { time: number; pre: Triple; post: Triple; mode: number };
export type ModelTrack = { bone: string; channel: "position" | "rotation" | "scale"; keys: Key[] };
type Clip = { duration: number; loop: boolean; hold: boolean; weight: number; tracks: ModelTrack[] };
export interface ModelRig {
  bones: (Pivot & { name: string; parent?: string; cubes: (Pivot & { origin: Triple; size: Triple; inflate: number })[] })[];
  locators?: Record<string, { bone: string; offset: Triple }>;
  states: Record<string, Clip[]>;
}

export function sampleTrack(keys: readonly {time:number;mode:number;pre:readonly number[];post:readonly number[]}[], time: number): Triple {
  if (time < keys[0].time) return keys[0].pre as Triple;
  let i = 0;
  while (i+1 < keys.length && keys[i+1].time <= time) i++;
  const a = keys[i], b = keys[i+1];
  if (!b || b.mode === 2) return a.post as Triple;
  const t = (time - a.time) / (b.time - a.time);
  function axis(k: number) {
    const x = a.post[k], y = b.pre[k];
    if (b.mode === 0) return x + (y - x) * t;
    const p = keys[i-1]?.post[k] ?? x, q = keys[i+2]?.pre[k] ?? y;
    return 0.5 * (2*x + (y-p)*t + (2*p-5*x+4*y-q)*t*t + (-p+3*x-3*y+q)*t*t*t);
  }
  return [axis(0), axis(1), axis(2)];
}

// Work in the shared geometry's Y-up pixels until the world transform.
// Keep the full affine basis: nonuniform scale followed by a rotation can shear a child.
type Frame = { origin: Vector3; x: Vector3; y: Vector3; z: Vector3 };
function direction(f: Frame, v: Vector3) {
  return vec.add(vec.scale(f.x,v.x),vec.add(vec.scale(f.y,v.y),vec.scale(f.z,v.z)));
}
function point(f: Frame, v: Vector3) { return vec.add(f.origin,direction(f,v)); }
const zero = [0,0,0] as const;
function child(parent: Frame, base: Triple, part: Pivot, move: readonly number[] = zero,
  angles: readonly number[] = part.rotation, scale: readonly number[] = [1,1,1]): Frame {
  const [x,y,z] = angles.map((n,i) => n*Math.PI/180*(i===2 ? 1 : -1));
  const cx=Math.cos(x), sx=Math.sin(x), cy=Math.cos(y), sy=Math.sin(y), cz=Math.cos(z), sz=Math.sin(z);
  const offset = part.pivot.map((p,i) => p-base[i]+move[i]);
  return {
    origin: point(parent, vec.of(offset[0], offset[1], offset[2])),
    x: vec.scale(direction(parent, vec.of(cz*cy,sz*cy,-sy)),scale[0]),
    y: vec.scale(direction(parent, vec.of(cz*sy*sx-sz*cx,sz*sy*sx+cz*cx,cy*sx)),scale[1]),
    z: vec.scale(direction(parent, vec.of(cz*sy*cx+sz*sx,sz*sy*cx-cz*sx,cy*cx)),scale[2]),
  };
}
function cross(a: Vector3,b: Vector3) {
  return vec.of(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);
}
function inverse(f: Frame) {
  const x=cross(f.y,f.z), y=cross(f.z,f.x), z=cross(f.x,f.y);
  const det=vec.dot(f.x,x);
  if (Math.abs(det)<1e-14) return;
  return (v: Vector3) => vec.of(vec.dot(v,x)/det,vec.dot(v,y)/det,vec.dot(v,z)/det);
}

type Pose = {rotations?: ReadonlyMap<string,Triple>; position: Vector3; yaw: number; age?: number};
export function sampleModel(rig: ModelRig, pose: Pose, state: string | undefined, tick: number): EntityModel {
  const yaw = pose.yaw*Math.PI/180, c = Math.cos(yaw)/16, s = Math.sin(yaw)/16;
  const root: Frame = { origin: pose.position, x: vec.of(c,0,s), y: vec.of(0,1/16,0), z: vec.of(s,0,-c) };
  const frames = new Map<string, { frame: Frame; pivot: Triple }>();
  const parts = new Map<string, ModelPart>();
  const shapes: { bone: string; cubeIndex: number; frame: Frame; min: Vector3; max: Vector3 }[] = [];
  const clips = state && Object.hasOwn(rig.states,state) ? rig.states[state] : [];
  for (const bone of rig.bones) {
    const parent = bone.parent ? frames.get(bone.parent) : undefined;
    const delta = { rotation: [...bone.rotation], position: [0,0,0], scale: [1,1,1] };
    for (const clip of clips) {
      const elapsed = tick/20;
      if (clip.duration && !clip.loop && !clip.hold && elapsed>clip.duration) continue;
      const time = clip.loop && clip.duration ? elapsed%clip.duration : Math.min(elapsed,clip.duration);
      for (const {bone: name,channel,keys} of clip.tracks) {
        if (name !== bone.name) continue;
        const values = sampleTrack(keys,time);
        for (let i=0;i<3;i++) delta[channel][i] += (values[i]-(channel==="scale"?1:0))*clip.weight;
      }
    }
    const driven = pose.rotations?.get(bone.name);
    if(driven) for(let i=0;i<3;i++) delta.rotation[i]+=driven[i];
    const frame=child(parent?.frame??root,parent?.pivot??zero,bone,delta.position,delta.rotation,delta.scale);
    frames.set(bone.name,{frame,pivot:bone.pivot});
    const cubes=bone.cubes.map((cube,cubeIndex) => {
      const local=child(frame,bone.pivot,cube);
      const min=vec.subtract(vec.of(...cube.origin),vec.of(...cube.pivot));
      const extra=vec.of(cube.inflate,cube.inflate,cube.inflate);
      const low=vec.subtract(min,extra), high=vec.add(vec.add(min,vec.of(...cube.size)),extra);
      shapes.push({bone:bone.name,cubeIndex,frame:local,min:low,max:high});
      return {
        center: point(local,vec.scale(vec.add(low,high),0.5)),
        get corners() {
          return Array.from({length:8},(_,i)=>point(local,vec.of(i&1?high.x:low.x,i&2?high.y:low.y,i&4?high.z:low.z)));
        },
      };
    });
    parts.set(bone.name,{position:frame.origin,cubes});
  }
  return {
    tick,state,parts,
    bone: name=>parts.get(name),
    locator(name) {
      if (!rig.locators || !Object.hasOwn(rig.locators, name)) return;
      const { bone, offset } = rig.locators[name];
      const parent = frames.get(bone);
      if (parent) return point(parent.frame, vec.of(...offset));
    },
    raycast(ray,dimension) {
      const {origin,direction: vector,distance}=ray;
      if (![origin.x,origin.y,origin.z,vector.x,vector.y,vector.z,distance].every(Number.isFinite)
        || distance<0 || !vec.length(vector)) throw Error("Invalid model ray");
      const unit=vec.normalize(vector);
      const block=dimension?.raycastBlock(origin,unit,distance);
      let nearest: ModelHit | undefined;
      for (const shape of shapes) {
        const local=inverse(shape.frame);
        if (!local) continue;
        // Do not normalize again. The slab parameter must stay in world units.
        const t=intersect({kind:"box",min:shape.min,max:shape.max},local(vec.subtract(origin,shape.frame.origin)),
          local(unit),nearest?.distance??distance);
        if (t===undefined || (block && t>=block.distance) || (nearest && t>=nearest.distance)) continue;
        nearest={bone:shape.bone,cubeIndex:shape.cubeIndex,distance:t,position:vec.add(origin,vec.scale(unit,t))};
      }
      return nearest;
    },
  };
}

export function liveRig(entity:Pick<Entity,"id"|"typeId">) {
 const model=models.get(entity.id);
 if(!model || model.typeId!==entity.typeId) throw Error("IK requires a loaded model: "+entity.typeId);
 return model;
}

const models = new Map<string, { rig: ModelRig; rotations:Map<string,Triple>; typeId: string; sample(pose: Pose): EntityModel }>();
export function currentModel(entity: Pick<Entity,"id"|"typeId">, read: ()=>Pose) {
  const model=models.get(entity.id);
  return model?.typeId===entity.typeId ? model.sample(read()) : undefined;
}

export function attachModel(entity: Entity, rig: ModelRig, now: ()=>number) {
  let state=entity.state, start=now(), cue: { state: string; tick: number } | undefined;
  function change(next: string | undefined) {
    if (next!==state) { state=next; start=now(); }
  }
  const rotations=new Map<string,Triple>();
  const model={
    rig, rotations, typeId:entity.typeId,
    sample(pose: Pose) {
      pose = {...pose, rotations};
      if (cue) return sampleModel(rig,pose,cue.state,cue.tick);
      change(entity.state);
      return sampleModel(rig,pose,state,pose.age??now()-start);
    },
  };
  models.set(entity.id,model);
  return {
    change,
    cue(name: string,tick: number,run: ()=>void) {
      const previous=cue;
      cue={state:name,tick};
      try { run(); } finally { cue=previous; }
    },
    dispose() { if(models.get(entity.id)===model) models.delete(entity.id); },
  };
}
