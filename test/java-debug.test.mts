import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createConnection} from "node:net";
import {createRequire} from "node:module";
import {zipSync,strToU8} from "fflate";
import {createJavaControl,stopJavaDebug} from "../lib/dev/java/control.mts";
import {startV8DebugBridge} from "../lib/dev/inspector/v8.mts";
import {launchJavaGame} from "../lib/dev/java/launcher.mts";
const {WebSocket}=createRequire(import.meta.url)("ws");

test("Java control isolates targets and rejects simultaneous ownership",async()=>{
 const root=mkdtempSync(join(tmpdir(),"rime-java-control-"));let stopped=0;
 const one=await createJavaControl(root,"fabric",async()=>{stopped++});
 const two=await createJavaControl(root,"neoforge",async()=>{});
 try{
  await assert.rejects(createJavaControl(root,"fabric",async()=>{}),/already running/);
  assert.equal(await stopJavaDebug(root,"fabric"),true);assert.equal(stopped,1);
  assert.ok(existsSync(join(root,".rimeweave/java-debug/neoforge/control.json")));
 }finally{await one.close();await one.close();await two.close();rmSync(root,{recursive:true,force:true})}
});

test("V8 debug bridge forwards queued CDP messages and releases a disconnected debugger",async()=>{
 const bridge=await startV8DebugBridge({httpPort:0});
 const client=new WebSocket(bridge.webSocketUrl);await new Promise<void>((ok,fail)=>{client.once("open",ok);client.once("error",fail)});
 client.send('{"id":1,"method":"Debugger.enable"}');
 const game=createConnection({host:"127.0.0.1",port:bridge.tcpPort});
 game.on("error",()=>{});let incoming="";game.on("data",(chunk:Buffer)=>incoming+=chunk.toString());
 async function waitFor(pattern:RegExp){for(let i=0;i<100;i++){if(pattern.test(incoming))return;await new Promise(done=>setTimeout(done,10))}throw Error(incoming)}
 try{
  await waitFor(/Debugger.enable/);client.close();await waitFor(/Runtime.runIfWaitingForDebugger/);assert.match(incoming,/Debugger.resume/);
 }finally{game.destroy();await bridge.close();await bridge.close()}
});

test("Java launcher refuses an unowned development directory and path traversal",()=>{
 const root=mkdtempSync(join(tmpdir(),"rime-java-launch-"));
 try{
  const mc=join(root,"mc"), version="Fabric Test",vd=join(mc,"versions",version),project=join(root,"project");
  mkdirSync(vd,{recursive:true});mkdirSync(project);mkdirSync(join(vd,version+"-natives"));
  writeFileSync(join(vd,version+".json"),JSON.stringify({mainClass:"net.fabricmc.loader.impl.launch.knot.KnotClient",libraries:[],arguments:{game:[]},assetIndex:{id:"17"}}));
  writeFileSync(join(vd,version+".jar"),zipSync({"version.json":strToU8(JSON.stringify({id:"1.21.1"}))}));
  const mod=join(root,"mod.jar");writeFileSync(mod,"mod");
  const dest=join(project,".rimeweave","run","fabric");mkdirSync(dest,{recursive:true});writeFileSync(join(dest,"sentinel"),"unchanged");
  const opts={target:"fabric" as const,minecraftRoot:mc,versionId:version,projectRoot:project,modId:"sample",modJar:mod,debugPort:1234};
  assert.throws(()=>launchJavaGame(opts),/non-empty development directory/);
  assert.equal(readFileSync(join(dest,"sentinel"),"utf8"),"unchanged");
  assert.throws(()=>launchJavaGame({...opts,versionId:"../outside"}),/Invalid version/);
  assert.throws(()=>launchJavaGame({...opts,world:"../outside"}),/Invalid world/);
 }finally{rmSync(root,{recursive:true,force:true})}
});
