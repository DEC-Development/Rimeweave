import {test} from "node:test";
import assert from "node:assert/strict";
import {VoxelWorld} from "../simulator/world.mts";

test("snapshot replacement is detached, atomic and omits air",()=>{
  const w=new VoxelWorld([{x:-8,y:-59,z:0,id:"a"}]);
  const saved=w.snapshot();
  w.setBlock(-8,-59,0,"minecraft:air");
  assert.deepEqual(w.snapshot(),[]);
  w.load(saved);
  assert.throws(()=>w.load([{x:0.1,y:0,z:0,id:"a"}]));
  assert.deepEqual(w.snapshot(),saved);
  w.load(w.blocks());
  assert.equal(w.getBlock(-8,-59,0),"a");
});
test("collision uses open upper faces, including negative cells",()=>{
  const w=new VoxelWorld([{x:-1,y:-1,z:0,id:"floor"}]);
  const top={x:0,y:2,z:1};
  assert.equal(w.collides({x:-.6,y:0,z:0},top),false);
  assert.equal(w.collides({x:-.6,y:-.01,z:0},top),true);
  assert.equal(w.collides({x:-.6,y:-.01,z:0},top,()=>false),false);
});
test("voxel rays return the closest face at metric range even on cell edges",()=>{
  const b={x:-2,y:0,z:0,id:"wall"};
  const w=new VoxelWorld([b]);
  const eye={x:1,y:0,z:.5}, dir={x:-4,y:0,z:0};
  assert.equal(w.raycast(eye,dir,1.99),undefined);
  assert.deepEqual(w.raycast(eye,dir,2),{block:b,distance:2,normal:{x:1,y:0,z:0}});
  assert.equal(w.raycast(eye,{x:0,y:0,z:0}),undefined);
  w.setBlock(1,0,0,"edge"); w.setBlock(1,1,0,"target");
  assert.equal(w.raycast({x:.5,y:.5,z:0},{x:1,y:1,z:0})?.block.id,"target");
});
