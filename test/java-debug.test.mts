import {createServer,createConnection} from "node:net";
import {once} from "node:events";
import {createDebugRelay} from "../lib/dev/java/session.mts";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {zipSync,strToU8} from "fflate";
import {createJavaControl,stopJavaDebug} from "../lib/dev/java/control.mts";
import {jdwpArgument,launchJavaGame} from "../lib/dev/java/launcher.mts";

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

test("Java debugger listens on loopback and allows startup without an attached IDE",()=>{
 assert.equal(jdwpArgument(9229),"-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=127.0.0.1:9229");
});

test("Java debug relay queues attach until the JVM listens and detaches on stop",{timeout:5000},async()=>{
 const relay=createDebugRelay();
 const jvm=createServer(socket=>socket.pipe(socket));
 jvm.listen(0,"127.0.0.1");await once(jvm,"listening");
 const address=jvm.address();assert.ok(address&&typeof address!=="string");
 const ide=createConnection(await relay.listen(0),"127.0.0.1");
 try {
  ide.write("JDWP-Handshake");
  relay.onOutput(Buffer.from(`Listening for transport dt_socket at address: ${address.port}\r\n`));
  assert.equal((await once(ide,"data"))[0].toString(),"JDWP-Handshake");
  const detached=once(ide,"close");await relay.close();await detached;
 }finally{ide.destroy();await relay.close();jvm.close();}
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
