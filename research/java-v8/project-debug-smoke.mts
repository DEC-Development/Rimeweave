import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { config } from "../../lib/compiler.mts";
import { runJavaDebug } from "../../lib/java-dev.mts";
const {WebSocket}=createRequire(import.meta.url)('ws');
const root=resolve('.rimeweave/V8Project'), c=config(root,'fabric');
const game=await runJavaDebug(c,'fabric',{minecraftRoot:'D:/Program Files/PCL/.minecraft',versionId:'Fabulously Optimized',fabricApiJar:'D:/Program Files/PCL/.minecraft/versions/Fabulously Optimized/mods/fabric-api-0.116.12+1.21.1.jar',inspectorPort:0,world:'New World'});
console.log('Started project game PID',game.child.pid,'with inspector',game.bridge.httpPort);
game.child.stdout?.on('data',d=>{const s=d.toString();if(/Loading Minecraft|mock|joined|Starting integrated/.test(s))process.stdout.write(s)});
game.child.stderr?.on('data',d=>process.stderr.write(d));
const source=readFileSync(game.debugFile,'utf8'), line=source.split('\n').findIndex(s=>s.includes('count++'));
if(line<0)throw Error('Unable to find bundle breakpoint line');
const socket=new WebSocket(game.bridge.webSocketUrl);await new Promise((ok,fail)=>{socket.once('open',ok);socket.once('error',fail)});
let hit;const paused=new Promise(done=>hit=done), pending=new Map();
socket.on('message',data=>{const m=JSON.parse(data.toString());if(m.id)pending.get(m.id)?.(m);if(m.method==='Debugger.paused'){console.log('PROJECT DEBUG PAUSED',JSON.stringify(m.params?.hitBreakpoints));hit(m);socket.send(JSON.stringify({id:4,method:'Debugger.disable'}));socket.send(JSON.stringify({id:5,method:'Debugger.resume'}));}});
function request(id,method,params){return new Promise((done,fail)=>{pending.set(id,done);socket.send(JSON.stringify({id,method,params}));setTimeout(()=>fail(Error(method+' timeout')),150000).unref()});}
try{
 await Promise.all([request(1,'Debugger.enable'),request(2,'Debugger.setBreakpointByUrl',{lineNumber:line,url:pathToFileURL(game.debugFile).href}),request(3,'Runtime.runIfWaitingForDebugger')]);
 const event=await Promise.race([paused,new Promise((_,fail)=>setTimeout(()=>fail(Error('Timeout waiting for game breakpoint')),150000))]);
 if(!event.params?.hitBreakpoints?.length)throw Error('Paused event did not match requested breakpoint');
 console.log('PASS PROJECT-LEVEL JAVA DEBUG');
}finally{socket.close();await game.close();console.log('Debugger detached; exit isolated game normally.');}
