import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { resolve, delimiter } from "node:path";
import assert from "node:assert/strict";
const require=createRequire(resolve('.rimeweave/v8-node/package.json'));
const { WebSocketServer, WebSocket }=require('ws');
const cp=['.rimeweave','.rimeweave/javet-6.0.5.jar','.rimeweave/javet-v8-windows-x86_64-6.0.5.jar'].map(p=>resolve(p)).join(delimiter);
const child=spawn('java',['-cp',cp,'InspectorStdio'],{stdio:['pipe','pipe','pipe']});
child.stderr.on('data', chunk=>process.stderr.write(chunk));
const server=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify([{id:'rimeweave',type:'node',title:'Javet V8',webSocketDebuggerUrl:`ws://127.0.0.1:${server.address().port}/inspect`}]))});
const wss=new WebSocketServer({server});
let connection;
wss.on('connection',socket=>{connection=socket; socket.on('message',d=>child.stdin.write(d.toString()+'\n'))});
createInterface({input:child.stdout}).on('line',line=>{if(connection?.readyState===WebSocket.OPEN)connection.send(line)});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const client=new WebSocket(`ws://127.0.0.1:${server.address().port}/inspect`);
await new Promise((done,fail)=>{client.on('open',done);client.on('error',fail)});
const responses=new Map();
client.on('message',data=>{const obj=JSON.parse(data.toString());if(obj.id)responses.get(obj.id)?.(obj);if(obj.method==='Debugger.paused'){console.log('WebSocket CDP breakpoint hit');client.send(JSON.stringify({id:4,method:'Debugger.resume'}));}});
function request(id,method,params){return new Promise((done,fail)=>{responses.set(id,done);client.send(JSON.stringify({id,method,params}));setTimeout(()=>fail(Error(method+' timeout')),5000).unref()})}
try {
 await request(1,'Debugger.enable');
 await request(2,'Debugger.setBreakpointByUrl',{lineNumber:1,url:'test.js'});
 await request(3,'Runtime.runIfWaitingForDebugger');
 const code=await new Promise(done=>child.on('exit',done));
 assert.equal(code,0);console.log('PASS');
} finally {client.close();wss.close();server.close();if(child.exitCode===null)child.kill()}
