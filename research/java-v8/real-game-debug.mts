import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { startV8DebugBridge } from "../../lib/v8-debug.mts";
import assert from "node:assert/strict";
const {WebSocket}=createRequire(import.meta.url)('ws');
const bridge=await startV8DebugBridge();
const socket=new WebSocket(bridge.webSocketUrl);await new Promise((ok,fail)=>{socket.once('open',ok);socket.once('error',fail)});
const pending=new Map();let stopped;
const paused=new Promise(done=>stopped=done);
socket.on('message',data=>{const m=JSON.parse(data.toString());if(m.id)pending.get(m.id)?.(m);if(m.method==='Debugger.paused'){console.log('REAL MINECRAFT V8 BREAKPOINT HIT');stopped(m);socket.send(JSON.stringify({id:4,method:'Debugger.disable'}));socket.send(JSON.stringify({id:5,method:'Debugger.resume'}));}});
function request(id,method,params){return new Promise((done,fail)=>{pending.set(id,done);socket.send(JSON.stringify({id,method,params}));setTimeout(()=>fail(Error(method+' timeout')),120000).unref()});}
const processGame=spawn(process.execPath,['research/java-v8/launch-fabric-experiment.mts'],{cwd:process.cwd(),env:{...process.env,RIMEWEAVE_EXPERIMENT_DEBUG_TCP:String(bridge.tcpPort)},stdio:['ignore','pipe','pipe']});
processGame.stdout.on('data',d=>{const text=d.toString();if(/Launching|joined|exited|ERROR|Failed/.test(text))process.stdout.write(text)});
processGame.stderr.on('data',d=>process.stderr.write(d));
try {
 await Promise.all([request(1,'Debugger.enable'),request(2,'Debugger.setBreakpointByUrl',{lineNumber:11,url:'rimeweave-bundle.js'}),request(3,'Runtime.runIfWaitingForDebugger')]);
 const event=await Promise.race([paused,new Promise((_,fail)=>setTimeout(()=>fail(Error('Game breakpoint timeout')),120000))]);
 assert.equal(event.method,'Debugger.paused');console.log('PASS: 1.21.4 Fabric actual game V8 breakpoint');
}finally{socket.close();await bridge.close();console.log('Game remains open for graceful exit in isolated test world.');}
