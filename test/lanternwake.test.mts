import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { config } from "../lib/project/config.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import { compileModelRigs } from "../lib/compiler/entities/model-rig.mts";
import { sampleModel } from "../sdk/entity-model.mts";
import { nativeStateId } from "../sdk/entity-runtime.mts";
import { vec, type Vector3 } from "../sdk/game.mts";
import { signal, projectileSignals } from "./bedrock-signals.mts";

const root=resolve("examples/lanternwake");
test("the compass can reach both fins and the star through the full idle animation", async()=>{
  const c=config(root,"bedrock");
  const rig=compileModelRigs(c,await loadEntities(c)).whale;
  const origin=vec.of(0,0,0);
  for(const yaw of [0,90,180,247]){
    const angle=yaw*Math.PI/180;
    const position=vec.of(11*Math.sin(angle),1.2,-11*Math.cos(angle));
    for(let tick=0;tick<80;tick+=2){
      const model=sampleModel(rig,{position,yaw},"idle",tick);
      for(const bone of ["west","east","crown"]){
        const direction = model.locator(bone + "_light");
        assert.ok(direction);
        assert.ok(model.bone(bone)?.cubes.some(cube => vec.distance(cube.center, direction) < 1e-8));
        const hit=model.raycast({origin,direction,distance:32});
        assert.equal(hit?.bone,bone,JSON.stringify({yaw,tick,bone,hit}));
      }
    }
  }
});

for (const realm of ["overworld", "winter_realms:winter"])
test("packaged Bedrock compass summons, lights and releases the whale in " + realm,async()=>{
  const [artifact]=await build(root,"bedrock",false);
  const files=unzipSync(readFileSync(artifact));
  const flight = JSON.parse(strFromU8(files["lanternwake_RP/animations/rw_star_dragon_motion.json"]))
    .animations["animation.lanternwake.star_dragon.flight"].bones;
  const spine = Object.keys(flight).filter(name => name !== "jaw");
  const updates: string[] = JSON.parse(strFromU8(files["lanternwake_RP/entity/star_dragon.entity.json"]))
    ["minecraft:client_entity"].description.scripts.pre_animation;
  assert.equal(updates.length, 29);
  assert.match(updates[0], /math\.exp\(-30\.0\*query\.delta_time\)/);
  assert.equal(spine.length, 14);
  for (const name of spine) {
    const [pitch, turn, roll] = flight[name].rotation;
    assert.equal(roll, 0);
    const targets = [
      "query.property('lanternwake:rw_view_ik_" + name + "_x')",
      "-(query.property('lanternwake:rw_view_ik_" + name + "_y'))",
    ];
    [pitch, turn].forEach((channel, i) => {
      const update = updates.find(line => line.startsWith(channel + "=math.lerprotate("));
      assert.ok(update?.includes("," + targets[i] + ",variable.rw_trail_mix)"));
    });
  }
  const actor = strFromU8(files["lanternwake_BP/entities/whale.json"]);
  // JSON.parse erases the integer/float distinction that the game enforces.
  assert.match(actor, /"lanternwake:rw_view_warmth"\s*:\s*\{[^}]*"default"\s*:\s*1\.0\s*,/);
  assert.match(actor, /"range"\s*:\s*\[\s*0\.0\s*,\s*1\.0\s*\]/);
  const properties = JSON.parse(actor)["minecraft:entity"].description.properties;
  assert.deepEqual(properties["lanternwake:rw_view_warmth"], {type:"float", range:[0,1], default:1, client_sync:true});
  const renders = strFromU8(files["lanternwake_RP/render_controllers/rw_whale.json"]);
  assert.match(renders, /query\.property\('lanternwake:rw_view_warmth'\)/);
  const description = JSON.parse(strFromU8(files["lanternwake_RP/entity/whale.entity.json"]))["minecraft:client_entity"].description;
  assert.equal(description.spawn_egg, undefined);
  assert.deepEqual(description.materials, {default:"entity_alphatest",layer_1:"entity_beam_additive"});
  assert.ok(!Object.keys(files).some(path=>path.endsWith(".material")));
  const start=signal(), scriptEventReceive=signal();
  const timers=new Map<number,{fn:()=>void;interval:number}>();
  let now=0, serial=0, spawned=false, stars=0, moves=0, blocked=false;
  function advance(count:number){
    for(let i=0;i<count;i++){
      now++;
      if (flying) dragon.location = vec.add(dragon.location, velocity);
      for(const [id,t] of [...timers]) if(timers.has(id)&&now%t.interval===0)t.fn();
    }
  }
  const messages:string[]=[], pitches:number[]=[];
  const eye=vec.of(0,70,0);
  let direction=vec.of(0,0,1);
  function handle(id:string,typeId:string){
    const data=new Map<string,string>();
    return {id,typeId,data,isValid:true,location:eye,dimension:{id:realm==="overworld"?"minecraft:overworld":realm},
      getComponent(){},getVelocity:()=>vec.of(0,0,0),getViewDirection:()=>direction,
      getDynamicProperty:(key:string)=>data.get(key),
      setDynamicProperty:(key:string,value:string)=>data.set(key,value)};
  }
  const changes: unknown[][] = [];
  const player={...handle("p","minecraft:player"),name:"Player",getRotation:()=>({x:0,y:0}),
    setPropertyOverrideForEntity(target: {id:string}, key:string, value:number) {changes.push([target.id,key,value]);},
    removePropertyOverrideForEntity(target: {id:string}, key:string) {changes.push([target.id,key,null]);},
    getHeadLocation:()=>eye,sendMessage:(text:string)=>messages.push(text)};
  const whale={...handle("w","lanternwake:whale"),state:"idle",rotation:{x:0,y:0},
    getRotation:()=>whale.rotation,setRotation:(r:{x:number;y:number})=>{whale.rotation=r;},
    getProperty:()=>nativeStateId(whale.state),
    triggerEvent(id:string){assert.equal(id,"lanternwake:rw_set_state_sail");whale.state="sail";},
    teleport(p:Vector3){moves++;whale.location=p;},remove(){spawned=false;}};
  let flying=false;
  let velocity = vec.of(0,0,0), corrections = 0;
  const angles=new Map<string,number>();
  const dragon={...handle("d","lanternwake:star_dragon"),rotation:{x:0,y:0},
    getRotation:()=>dragon.rotation,setRotation:(r:{x:number;y:number})=>{dragon.rotation=r;},
    getProperty:()=>nativeStateId("idle"),
    setProperty(key:string,value:number){assert.ok(Number.isFinite(value));angles.set(key,value);},
    clearVelocity(){velocity=vec.of(0,0,0);},
    applyImpulse(v:Vector3){velocity=vec.add(velocity,v);},
    teleport(p:Vector3){corrections++;dragon.location=p;},remove(){flying=false;}};
  const dimension={
    getBlockFromRay:()=>blocked?{block:{location:vec.of(0,70,1),typeId:"minecraft:stone",permutation:{getAllStates:()=>({})}},faceLocation:vec.of(0,0,0)}:undefined,
    spawnEntity(id:string,p:Vector3){
      if(id===dragon.typeId){flying=true;dragon.location=p;return dragon;}
      assert.equal(id,whale.typeId);spawned=true;whale.location=p;return whale;
    },
    spawnParticle(id:string){assert.equal(id,"lanternwake:starlight");stars++;},
    playSound(_id:string,_pos:Vector3,opts:{pitch:number}){pitches.push(opts.pitch);},
  };
  const mock={
    world:{beforeEvents:{worldInitialize:start},afterEvents:projectileSignals(),getAllPlayers:()=>[player],
      getEntity:(id:string)=>id==="p"?player:id==="w"&&spawned?whale:id==="d"&&flying?dragon:undefined,
      getDimension:(id:string)=>({...(id===realm?dimension:{}),getEntities:({type}:{type?:string})=>
        id===realm?[...(spawned?[whale]:[]),...(flying?[dragon]:[])].filter(actor=>!type||actor.typeId===type):[]})},
    system:{get currentTick(){return now;},afterEvents:{scriptEventReceive},runInterval(fn:()=>void,interval:number){
      timers.set(++serial,{fn,interval});return serial;
    },clearRun(id:number){timers.delete(id);}},
  };
  const globals=globalThis as Record<string,unknown>;
  globals.__rwLantern=mock;
  const url=(source:string)=>"data:text/javascript;base64,"+Buffer.from(source).toString("base64");
  const api=url("export const {world,system}=globalThis.__rwLantern; export class MolangVariableMap{setFloat(){}} export class ItemStack{} export class BlockPermutation{}");
  try{
    const script=strFromU8(files["lanternwake_BP/scripts/main.js"]).replaceAll('from "@minecraft/server"','from "'+api+'#'+realm+'"');
    await import(url(script));
    let use!:(event:unknown)=>void;
    let pearl!:typeof use;
    start.fire({itemComponentRegistry:{registerCustomComponent(id:string,callbacks:{onUse:typeof use}){
      if (id === "lanternwake:rw_item_compass") use = callbacks.onUse;
      else {assert.equal(id, "lanternwake:rw_item_dragon_pearl");pearl=callbacks.onUse;}
    }}});
    function aim(x:number,y:number,z:number){
      direction=vec.normalize(vec.of(x,y,z));
      use({source:player,itemStack:{typeId:"lanternwake:compass",amount:1}});
      advance(7);
    }
    const baseline=timers.size;
    aim(0,0,1);
    assert.ok(spawned);
    assert.equal(whale.rotation.y,180);
    aim(0,3.25,7.3);
    assert.match(messages.at(-1)!,/沉睡/);
    blocked=true;
    aim(3,2.4,11);
    assert.equal(whale.data.size,0);
    blocked=false;
    aim(3,2.65,11);
    assert.match(messages.at(-1)!,/还差/);
    aim(3,2.95,11);
    assert.match(messages.at(-1)!,/已经亮/);
    aim(-3,3.1,11);
    assert.match(messages.at(-1)!,/双鳍已亮/);
    assert.equal(whale.data.get("lanternwake:lit"), "3");
    aim(0,3.55,7.3);
    assert.equal(whale.state,"sail");
    assert.deepEqual(changes,[0.15,0.55,0.9,null].map(value=>["w","lanternwake:rw_view_warmth",value]));
    assert.equal(player.data.get("lanternwake:voyages"),"1");
    advance(125);
    assert.equal(spawned,false);
    assert.equal(moves,59);
    assert.ok(whale.location.z<0);
    assert.ok(stars>700);
    assert.ok(pitches.length>=3);
    assert.equal(timers.size,baseline);
    const summon=()=>pearl({source:player,itemStack:{typeId:"lanternwake:dragon_pearl",amount:1}});
    summon();
    advance(161);
    assert.ok(flying);
    assert.ok(Math.abs(dragon.location.y-74)<1);
    assert.equal(angles.size,28);
    assert.ok(Math.abs(angles.get("lanternwake:rw_view_ik_comet_y")!)>0.01);
    advance(160);
    assert.ok(Math.abs(dragon.location.y-82)<1);
    assert.equal(corrections,0);
    dragon.location=vec.add(dragon.location,vec.of(5,0,0));
    advance(1);
    assert.equal(corrections,1);
    summon();
    advance(10);
    assert.equal(flying,false);
    assert.equal(timers.size,baseline);
  } finally { delete globals.__rwLantern; }
});
