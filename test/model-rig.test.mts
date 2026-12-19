import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { config } from "../lib/project/config.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import { compileModelRigs } from "../lib/compiler/entities/model-rig.mts";
import { createEntityBindings, bindEntityDefinitions } from "../sdk/entity-runtime.mts";
import { createGameAccess } from "../sdk/game-runtime.mts";
import { vec } from "../sdk/game.mts";
import { sampleModel } from "../sdk/entity-model.mts";
import { createParticleManager } from "../sdk/particle-manager.mts";

test("model queries follow native action ticks, cue frames, occlusion and unload",async()=>{
  const c=config(resolve("examples/entity-visuals"),"bedrock");
  const guard=(await loadEntities(c)).find(e=>e.id==="training_guard")!;
  const rig=compileModelRigs(c,[guard]).training_guard;
  const pose={position:vec.of(0,0,0),yaw:0};
  const ray={origin:vec.of(6/16,18/16,2),direction:vec.of(0,0,-2),distance:3};
  const idle=sampleModel(rig,pose,"idle",0);
  const swing=sampleModel(rig,pose,"swing",10);
  assert.deepEqual(idle.locator("staff_tip"), vec.of(10 / 16, 23 / 16, 4 / 16));
  assert.deepEqual(swing.locator("staff_tip"), swing.bone("crystal")!.position);
  assert.notDeepEqual(swing.locator("staff_tip"), idle.locator("staff_tip"));
  assert.deepEqual(swing.locator("shield_center"), vec.of(-7 / 16, 10.5 / 16, 7.5 / 16));
  assert.equal(swing.locator("missing"), undefined);
  assert.equal(swing.locator("constructor"), undefined);
  assert.deepEqual(idle.bone("arm")!.cubes[0].center,vec.of(6/16,13/16,0));
  assert.deepEqual(swing.bone("arm")!.cubes[0].center,vec.of(6/16,18/16,5/16));
  assert.equal(swing.bone("arm")!.cubes[0].corners.length,8);
  assert.equal(swing.raycast(ray)?.bone,"arm");
  assert.equal(swing.raycast(ray)?.distance,2-10/16);
  assert.equal(idle.raycast({...ray,distance:1.5}),undefined);
  assert.equal(swing.raycast(ray,{raycastBlock:()=>({distance:1,position:pose.position,block:{position:pose.position,states:{},typeId:"minecraft:stone"}})}),undefined);
  const turned=sampleModel(rig,{...pose,yaw:90},"swing",10);
  assert.ok(vec.distance(turned.bone("arm")!.cubes[0].center,vec.of(-5/16,18/16,6/16))<1e-8);
  let state="idle",loaded=true,removed=0,age:number|undefined;
  const game=createGameAccess(op=>{
    if(op==="entity.snapshot")return {alive:true};
    if(op==="entity.pose")return {...pose,age};
    throw Error(op);
  },id=>({...id,get state(){return state;},triggerEvent(){}}));
  const handle=()=>game.entity({id:"t",typeId:"winter_visuals:training_guard"});
  const timers=new Map<number,()=>void>();
  let next=0;
  const events:{entityId:string;eventId:string}[]=[];
  const bindings=createEntityBindings({
    world:{getEntities:()=>loaded?[handle()]:[]},
    system:{runInterval(fn){timers.set(++next,fn);return next;},clearRun(id){timers.delete(id);}},
  },{watch:()=>({dispose(){},drain:()=>events.splice(0)})});
  let cueTick=-1;
  guard.stateMachine!.states.swing.timeline=[{tick:10,run:self=>{cueTick=self.model!.tick;}}];
  guard.controller=(_self,resources)=>({onAttach(){
    resources.own(()=>removed++);
    resources.interval(()=>{},2);
  }});
  bindEntityDefinitions(c.id,[guard],bindings,rig);
  const tick=timers.get(1)!;
  tick();
  assert.equal(timers.size,2);
  state="swing";tick();tick();
  assert.equal(handle().model!.tick,1);
  age=8;
  events.push({entityId:"t",eventId:"winter_visuals:rw_cue_swing_0"});
  tick();
  assert.equal(cueTick,10);
  assert.equal(handle().model!.tick,8);
  loaded=false;tick();
  assert.equal(timers.size,1);
  assert.equal(handle().model,undefined);
  assert.equal(removed,1);
  loaded=true;tick();bindings.dispose();
  assert.equal(removed,2);
  assert.equal(timers.size,0);
  assert.throws(()=>compileModelRigs(c,[{...guard,client:{...guard.client!,hitboxes:["typo"]}}]),/unknown bone/);
});

test("particles share the runtime clock and release pending work on shutdown",()=>{
  const log:string[]=[];
  let step:()=>void=()=>{};
  let closed=0;
  const manager=createParticleManager({spawn(effect:string|{id:string}){log.push(typeof effect==="string"?effect:effect.id);}},
    {runInterval(fn){step=fn;return 0;},clearRun(){closed++;}});
  const location={dimension:"overworld",x:0,y:80,z:0} as const;
  manager.setLimits({maxParticles:200,maxEmittersPerTick:1,unknownEffectEstimate:{particles:100,lifetimeTicks:2}});
  manager.spawn("demo:a",location);
  manager.spawn("demo:b",location);
  manager.spawn("demo:c",location);
  assert.deepEqual(log,["demo:a"]);
  assert.equal(manager.stats.dropped,1);
  step();
  assert.deepEqual(log,["demo:a","demo:b"]);
  step();
  assert.equal(manager.stats.reserved,100);
  manager.dispose();
  assert.equal(closed,1);
});
