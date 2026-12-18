import {mkdirSync,writeFileSync,readdirSync,readFileSync} from "node:fs";
import {resolve,join,delimiter} from "node:path";
import {execFileSync} from "node:child_process";
import {zipSync,strToU8} from "fflate";
import {java} from "../../lib/targets/java.mts";
import {bundleJavaRuntime} from "../../lib/targets/java-runtime.mts";
import {javaV8Runtime} from "../../lib/targets/java-v8-runtime.mts";
const root=resolve('.rimeweave/v8-pack-test');mkdirSync(join(root,'src'),{recursive:true});
const entry=join(root,'src','main.mts');
writeFileSync(entry,`import {world,system} from "@dec-development/rimeweave/runtime";
let count=0;const timer=system.runInterval(()=>{count++;for(const p of world.getPlayers()){p.sendMessage(p.name+":"+count);if(count===2){p.runCommand("say ok");system.clearRun(timer)}}},1);`);
const c={root,entry,id:'mock',name:'Mock',version:'1.0.0',targets:['fabric']};
const js=await bundleJavaRuntime(c);
const sources=[];function visit(dir){for(const e of readdirSync(dir,{withFileTypes:true})){const f=join(dir,e.name);if(e.isDirectory())visit(f);else if(f.endsWith('.java'))sources.push(f)}}visit(resolve('runtime/java/test/mocks'));
execFileSync('javac',['-encoding','UTF-8','--release','21','-d',root,...sources],{stdio:'inherit'});
for(const target of ['fabric','neoforge']){
 const files={...java(c,{schema:1,rules:[]},target,true),...javaV8Runtime(c,js)};
 const entries=Object.fromEntries(Object.entries(files).map(([k,v])=>[k,typeof v==='string'?strToU8(v):v]));
 const jar=join(root,target+'.jar');writeFileSync(jar,zipSync(entries));
 execFileSync('java',['-cp',[root,jar].join(delimiter),'dev.rimeweave.'+(target==='fabric'?'AdapterSmoke':'NeoSmoke')],{stdio:'inherit'});
}
console.log('V8 PACK MOCK PASS');
