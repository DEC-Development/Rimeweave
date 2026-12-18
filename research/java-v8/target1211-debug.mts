import { createRequire } from "node:module";
import {resolve} from "node:path";
import {startV8DebugBridge} from "../../lib/v8-debug.mts";
import {launchJavaGame} from "../../lib/java-game.mts";
const {WebSocket}=createRequire(import.meta.url)('ws');
const bridge=await startV8DebugBridge();
const socket=new WebSocket(bridge.webSocketUrl);await new Promise((ok,fail)=>{socket.once('open',ok);socket.once('error',fail)});
const pending=new Map();let stop;
const hit=new Promise(done=>stop=done);
socket.on('message',data=>{const m=JSON.parse(data.toString());if(m.id)pending.get(m.id)?.(m);if(m.method==='Debugger.paused'){console.log('REAL MINECRAFT 1.21.1 BREAKPOINT HIT',m.callFrames?.[0]?.location);stop(m);socket.send(JSON.stringify({id:4,method:'Debugger.disable'}));socket.send(JSON.stringify({id:5,method:'Debugger.resume'}));}});
function request(id,method,params){return new Promise((done,fail)=>{pending.set(id,done);socket.send(JSON.stringify({id,method,params}));setTimeout(()=>fail(Error(method+' timeout')),180000).unref()});}
const instance=launchJavaGame({target:'fabric',minecraftRoot:'D:/Program Files/PCL/.minecraft',versionId:'Fabulously Optimized',projectRoot:resolve('.rimeweave/v8-real-1211'),modId:'mock',modJar:resolve('.rimeweave/v8-pack-test/fabric.jar'),fabricApiJar:'D:/Program Files/PCL/.minecraft/versions/Fabulously Optimized/mods/fabric-api-0.116.12+1.21.1.jar',debugPort:bridge.tcpPort});
console.log('PID',instance.child.pid,'isolated',instance.gameDirectory);
instance.child.stdout.on('data',d=>{const s=d.toString();if(/Loading Minecraft|mock|joined|ERROR|Failed|Starting integrated/.test(s))process.stdout.write(s)});
instance.child.stderr.on('data',d=>process.stderr.write(d));
try{
 await Promise.all([request(1,'Debugger.enable'),request(2,'Debugger.setBreakpointByUrl',{lineNumber:11,url:'rimeweave-bundle.js'}),request(3,'Runtime.runIfWaitingForDebugger')]);
 await hit;console.log('PASS REAL FABRIC 1.21.1 GAME CDP BREAKPOINT');
}finally{socket.close();await bridge.close();console.log('Leave game open for graceful exit.');}
