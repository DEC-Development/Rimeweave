import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { resolve, delimiter } from "node:path";
import { startV8DebugBridge } from "../../lib/v8-debug.mts";
import assert from "node:assert/strict";
const {WebSocket}=createRequire(import.meta.url)('ws');
const target=process.argv[2]??'fabric';if(!['fabric','neoforge'].includes(target))throw Error('Expected fabric or neoforge');
const bridge=await startV8DebugBridge();
const client=new WebSocket(bridge.webSocketUrl);await new Promise((done,fail)=>{client.once('open',done);client.once('error',fail)});
const pending=new Map();let pauses=0;
client.on('message',data=>{const m=JSON.parse(data.toString());if(m.id)pending.get(m.id)?.(m);if(m.method==='Debugger.paused'){pauses++;console.log('V8 MOD JAR BREAKPOINT');client.send(JSON.stringify({id:4,method:'Debugger.resume'}));}});
function request(id,method,params){return new Promise((done,fail)=>{pending.set(id,done);client.send(JSON.stringify({id,method,params}));setTimeout(()=>fail(Error(method+' timeout')),15000).unref()});}
const cp=['.rimeweave/v8-pack-test','.rimeweave/v8-pack-test/'+target+'.jar'].map(x=>resolve(x)).join(delimiter);
const game=spawn('java',['-Drimeweave.debug.modid=mock','-Drimeweave.debug.port='+bridge.tcpPort,'-cp',cp,'dev.rimeweave.'+(target==='fabric'?'AdapterSmoke':'NeoSmoke')]);
game.stderr.on('data',d=>process.stderr.write(d));game.stdout.on('data',d=>process.stdout.write(d));
try {
 await request(1,'Debugger.enable');await request(2,'Debugger.setBreakpointByUrl',{lineNumber:11,url:'rimeweave-bundle.js'});await request(3,'Runtime.runIfWaitingForDebugger');
 const exit=await new Promise(done=>game.once('exit',done));assert.equal(exit,0);assert.ok(pauses>0);console.log('PASS');
}finally{client.close();await bridge.close();if(game.exitCode===null)game.kill();}
