import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {copyFileSync, mkdirSync} from "node:fs";
import {resolve,basename} from "node:path";
import {build} from "@dec-development/rimeweave/compiler";
import {textures} from "./tools/textures.mjs";
process.chdir(fileURLToPath(new URL(".",import.meta.url)));
const target=process.argv[2];
execFileSync(process.platform==="win32"?"python":"python3",["tools/blocks.py"],{stdio:"inherit"});
textures();
mkdirSync("dist",{recursive:true});
if(target!=="web"){
 const outputs=await build(resolve(".rimeweave/project"),target,true,{wiki:!target});
 for(const path of outputs)copyFileSync(path,"dist/"+basename(path));
}
if(!target||target==="web")await import("./tools/web.mjs");
