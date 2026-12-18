import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";

const bundled = await build({entryPoints:["tools/vscode/sidebar.mts"],bundle:true,platform:"node",format:"cjs",external:["vscode"],write:false,logLevel:"silent"});
const require = createRequire(import.meta.url);
const module = {exports:{} as {launchTarget:(c:object)=>string}};
new Function("require","module","exports",bundled.outputFiles[0].text)((name:string)=>name==="vscode"?{}:require(name),module,module.exports);

test("sidebar identifies generated launch configurations and preserves custom entries", () => {
  const target = module.exports.launchTarget;
  assert.equal(target({name:"Rimeweave: fabric 游戏调试",type:"pwa-node",preLaunchTask:"Rimeweave: 启动 fabric 游戏"}),"fabric");
  assert.equal(target({name:"custom",type:"pwa-node",preLaunchTask:"Rimeweave: 启动 neoforge 游戏"}),"neoforge");
  assert.equal(target({name:"Bedrock",type:"minecraft-js"}),"bedrock");
  assert.equal(target({name:"custom debug",type:"node"}),"other");
  assert.equal(target({name:"网易游戏"}),"netease");
});

test("sidebar selects launch configurations and stops only its own session", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"rime-sidebar-"));
  try {
    fs.writeFileSync(path.join(dir,"rimeweave.json"),JSON.stringify({name:"Test",id:"test",mode:"runtime",targets:["fabric","neoforge","bedrock","netease"]}));
    const cli=path.join(dir,"node_modules","@dec-development","rimeweave","lib");fs.mkdirSync(cli,{recursive:true});fs.writeFileSync(path.join(cli,"cli.mts"),"");
    const uri={fsPath:path.join(dir,"rimeweave.json"),toString:()=>"test-uri"};const folder={uri:{fsPath:dir}};
    const noop=()=>({dispose(){}});let start:(s:any)=>void=()=>{};let receive:(m:any)=>Promise<unknown>=async()=>{};let stopped:any;let command:any;let state:any;
    const vscode={Uri:{parse:()=>uri},workspace:{isTrusted:true,createFileSystemWatcher:()=>({dispose(){},onDidChange:noop,onDidCreate:noop,onDidDelete:noop}),onDidChangeWorkspaceFolders:noop,onDidChangeConfiguration:noop,findFiles:async()=>[uri],getWorkspaceFolder:()=>folder,getConfiguration:()=>({get:()=>[{name:"Fabric A",preLaunchTask:"启动 fabric"},{name:"Fabric B",preLaunchTask:"启动 fabric"},{name:"Bedrock",type:"minecraft-js"}]})},debug:{onDidStartDebugSession:(cb:any)=>{start=cb;return noop()},onDidTerminateDebugSession:noop,stopDebugging:(s:any)=>{stopped=s}},commands:{executeCommand:(...args:any[])=>{command=args}}};
    const mod={exports:{} as any};new Function("require","module","exports",bundled.outputFiles[0].text)((name:string)=>name==="vscode"?vscode:require(name),mod,mod.exports);
    const sidebar=new mod.exports.Sidebar({subscriptions:[]});
    sidebar.resolveWebviewView({webview:{options:{},html:"",postMessage:async(m:any)=>{state=m},onDidReceiveMessage:(cb:any)=>{receive=cb}},onDidDispose:noop});
    await sidebar.refresh();
    assert.equal(state.configs.length,3);assert.deepEqual(state.configs.map((c:any)=>c.target),["fabric","fabric","bedrock"]);
    assert.equal(state.configs.some((c:any)=>c.target==="netease"),false);
    await receive({type:"run",value:"Fabric B"});assert.deepEqual(command,["rimeweave.debug",uri,undefined,"Fabric B"]);
    const mine={id:"mine",name:"Fabric B",configuration:{},workspaceFolder:folder};const other={id:"other",name:"Other",configuration:{},workspaceFolder:{uri:{fsPath:dir+"-other"}}};start(mine);start(other);
    await receive({type:"stop",value:"other"});assert.equal(stopped,undefined);
    await receive({type:"stop",value:"mine"});assert.equal(stopped,mine);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
