import { blockRef } from "../sdk/resource.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { createGameAccess } from "../sdk/game-runtime.mts";
import { vec } from "../sdk/game.mts";
import { updateGuide } from "../examples/entity-visuals/src/guide.mts";
import { createGameEvents } from "../sdk/event-runtime.mts";
import { build } from "../lib/build/build.mts";
import { readFileSync } from "node:fs";
import { unzipSync,strFromU8 } from "fflate";
import { resolve } from "node:path";

test("shared game handles use native identity, query, inventory and persistent storage",()=>{
  const one={id:"1",typeId:"minecraft:player",name:"Alex"},two={id:"2",typeId:"minecraft:zombie"};
  const state={position:vec.of(1,2,3),velocity:vec.of(0,0,0),viewDirection:vec.of(1,0,0),dimension:"overworld",alive:true,health:20,maxHealth:20,inventorySize:36};
  const saved=new Map<string,string>(),calls:string[]=[];
  const access=createGameAccess((op,args)=>{
    calls.push(op);
    switch(op){
      case "entity.find":return args.id===one.id?one:args.id===two.id?two:null;
      case "entity.snapshot":return state;
      case "entity.velocity":state.velocity=args.value as typeof state.velocity;return;
      case "entity.damage":state.health-=Number(args.amount);return true;
      case "data.get":return saved.get(`${args.id}:${args.key}`)??null;
      case "data.set":{const key=`${args.id}:${args.key}`;if(args.value===null)saved.delete(key);else saved.set(key,String(args.value));return;}
      case "dimension.entities":assert.equal(args.radius,5);return [one,two];
      case "inventory.add":return 2;
      case "dimension.setBlock":assert.equal(args.typeId,"winter:test");assert.deepEqual(args.states,{growth:1});return;
      default:throw Error(op);
    }
  },identity=>({...identity,state:undefined,triggerEvent(){}}),"winter");
  const player=access.getEntity(one.id)!;
  assert.deepEqual(player.position,vec.of(1,2,3));
  player.velocity=vec.of(1,0,0);
  assert.deepEqual(player.velocity,vec.of(1,0,0));
  assert.equal(player.damage(3),true);
  assert.equal(player.health,17);
  player.data.set("skill",{level:3});
  assert.deepEqual(access.getEntity(one.id)!.data.get("skill"),{level:3});
  assert.equal(access.data.get("skill"),undefined);
  player.data.delete("skill");assert.equal(player.data.get("skill"),undefined);
  assert.equal(player.inventory!.add({typeId:"minecraft:stone",count:64}),2);
  assert.throws(()=>player.inventory!.get(36),/slot/);
  assert.deepEqual(player.dimension.getEntities({location:player.position,radius:5,exclude:[player]}).map(entity=>entity.id),[two.id]);
  player.dimension.setBlock(player.position,blockRef("test"),{growth:1});
  assert.throws(()=>player.damage(NaN),/finite/);
  assert.ok(calls.includes("entity.damage"));
});

test("Sentinel guide follows players into another pack's dimension and back",()=>{
  const rays:string[]=[];
  let dimension="minecraft:overworld";
  const access=createGameAccess((op,args)=>{
    switch(op){
      case "entity.find":return {id:"1",typeId:"minecraft:player",name:"Alex"};
      case "entity.snapshot":return {dimension,viewDirection:vec.of(1,0,0),alive:true};
      case "entity.eye":return vec.of(0,65,0);
      case "dimension.raycastBlock":
      case "dimension.raycastEntities":
        assert.equal(args.distance,10);
        rays.push(String(args.dimension));
        return op==="dimension.raycastBlock"?null:[];
      default:throw Error(op);
    }
  },identity=>({...identity,state:undefined,triggerEvent(){}}));
  const player=access.getPlayer("1")!;
  for(dimension of ["minecraft:overworld","winter_realms:winter","minecraft:overworld"]){
    updateGuide([player]);
  }
  assert.deepEqual(rays,["overworld","overworld","winter_realms:winter","winter_realms:winter","overworld","overworld"]);
});

test("damage hook cancellation remains synchronous",()=>{
  let dispatch:(data:object,cancel?:()=>void)=>void=()=>{};
  const bus=createGameEvents({supports:()=>true,subscribe(_name,callback){dispatch=callback;return ()=>{};}});
  let canceled=false;
  bus.entity.hurt.before.subscribe(event=>{assert.equal(event.amount,4);event.cancel();});
  dispatch({entity:{id:"2",typeId:"minecraft:zombie"},amount:4,cause:"magic"},()=>{canceled=true;});
  assert.equal(canceled,true);
});

test("gameplay addon contains block permutations, native flying ranged AI and animation assets",async()=>{
  const [path]=await build(resolve("examples/blocks-items"),"bedrock",false);
  const files=unzipSync(readFileSync(path));
  const block=JSON.parse(strFromU8(files["frost_content_BP/blocks/frost_crystal.json"]))["minecraft:block"];
  assert.deepEqual(block.description.states["frost_content:growth"],[0,1,2]);
  assert.equal(block.permutations.length,1);
  assert.deepEqual(block.components["minecraft:collision_box"].size,[12,12,12]);
  const entity=JSON.parse(strFromU8(files["frost_content_BP/entities/airborne_guard.json"]))["minecraft:entity"];
  assert.ok(entity.components["minecraft:navigation.fly"]);
  assert.equal(entity.component_groups["frost_content:rw_state_idle"]["minecraft:shooter"].def,"frost_content:frost_shard");
  assert.ok(files["frost_content_RP/animations/frostling.animation.json"]);
});
