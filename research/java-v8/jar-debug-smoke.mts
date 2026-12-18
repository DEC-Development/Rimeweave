import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { createInterface } from "node:readline";
import { resolve, delimiter } from "node:path";
import assert from "node:assert/strict";
const {WebSocketServer,WebSocket}=createRequire(resolve('.rimeweave/v8-node/package.json'))('ws');
const target=process.argv[2]??'fabric';if(!['fabric','neoforge'].includes(target))throw Error('Expected fabric or neoforge');
const cp=['.rimeweave/v8-pack-test','.rimeweave/v8-pack-test/'+target+'.jar'].map(p=>resolve(p)).join(delimiter);
const tcp=createTcpServer();tcp.listen(0,'127.0.0.1');await new Promise(done=>tcp.once('listening',done));
const java=spawn('java',['-Drimeweave.debug.modid=mock','-Drimeweave.debug.port='+tcp.address().port,'-cp',cp,'dev.rimeweave.'+(target==='fabric'?'AdapterSmoke':'NeoSmoke')],{stdio:['ignore','pipe','pipe']});
java.stderr.on('data',d=>process.stderr.write(d));java.stdout.on('data',d=>process.stdout.write(d));
const connection=await new Promise((done,fail)=>{tcp.once('connection',done);java.once('exit',n=>fail(Error('java exited '+n)))});
const http=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify([{id:'rimeweave',type:'node',webSocketDebuggerUrl:`ws://127.0.0.1:${http.address().port}/inspect`}]));});
const wss=new WebSocketServer({server:http});let peer;
wss.on('connection',socket=>{peer=socket;socket.on('message',data=>connection.write(data.toString()+'\n'));});
createInterface({input:connection}).on('line',line=>{if(peer?.readyState===WebSocket.OPEN)peer.send(line)});
http.listen(0,'127.0.0.1');await new Promise(done=>http.once('listening',done));
const client=new WebSocket(`ws://127.0.0.1:${http.address().port}/inspect`);await new Promise(done=>client.once('open',done));
const pending=new Map();let pauses=0;
client.on('message',data=>{const m=JSON.parse(data.toString());if(m.id)pending.get(m.id)?.(m);if(m.method==='Debugger.paused'){pauses++;console.log('GAME HOST CDP PAUSED');client.send(JSON.stringify({id:4,method:'Debugger.resume'}));}});
function request(id,method,params){return new Promise((done,fail)=>{pending.set(id,done);client.send(JSON.stringify({id,method,params}));setTimeout(()=>fail(Error(method+' timeout')),5000).unref();});}
try{
 await request(1,'Debugger.enable');await request(2,'Debugger.setBreakpointByUrl',{lineNumber:11,url:'rimeweave-bundle.js'});await request(3,'Runtime.runIfWaitingForDebugger');
 const exit=await new Promise(done=>java.once('exit',done));assert.equal(exit,0);assert.ok(pauses>0);console.log('PASS');
}finally{client.close();wss.close();http.close();connection.destroy();tcp.close();if(java.exitCode===null)java.kill();}
