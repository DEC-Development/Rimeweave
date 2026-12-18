import { existsSync, readFileSync, mkdirSync, writeFileSync, cpSync } from "node:fs";
import { basename, join, resolve, delimiter } from "node:path";
import { spawn } from "node:child_process";
import { unzipSync, zipSync, strToU8, strFromU8 } from "fflate";

// Local experiment only. It uses a fake offline account and a fresh isolated game directory.
const mc=resolve("D:/Program Files/PCL/.minecraft"),version="1.21.4-Fabric 0.16.9";
const versionDir=join(mc,"versions",version);
const meta=JSON.parse(readFileSync(join(versionDir,version+".json"),"utf8"));
const dir=resolve(".rimeweave/v8-real-fabric-1.21.4");
mkdirSync(join(dir,"mods"),{recursive:true});
cpSync(join(versionDir,version+"-natives"),join(dir,"natives"),{recursive:true});
cpSync(join(versionDir,"mods/fabric-api-0.119.4+1.21.4.jar"),join(dir,"mods/fabric-api.jar"));
const jar=unzipSync(readFileSync(resolve(".rimeweave/v8-pack-test/fabric.jar")));
const manifest=JSON.parse(strFromU8(jar["fabric.mod.json"]));
manifest.depends.minecraft="1.21.4";manifest.depends.fabricloader=">=0.16.9";manifest.depends["fabric-api"]=">=0.119.4";
jar["fabric.mod.json"]=strToU8(JSON.stringify(manifest));
writeFileSync(join(dir,"mods/mock.jar"),zipSync(jar));
const selected=new Map();
for(const lib of meta.libraries){
 let allow=!lib.rules;
 for(const rule of lib.rules??[]){const os=rule.os??{},feat=rule.features??{};
  if(!Object.keys(feat).length&&(!os.name||os.name==="windows")&&(!os.arch||os.arch==="x86_64"||os.arch==="amd64"))allow=rule.action==="allow";
 }
 const parts=lib.name.split(":");
 const path=lib.downloads?.artifact?.path??(parts.length>=3?parts[0].replaceAll(".","/")+"/"+parts[1]+"/"+parts[2]+"/"+parts[1]+"-"+parts[2]+(parts[3]?"-"+parts[3]:"")+".jar":undefined);
 if(allow&&path){const file=join(mc,"libraries",path);if(!existsSync(file))throw Error("Missing dependency "+file);selected.set(parts[0]+":"+parts[1]+":"+(parts[3]??""),file);}
}
const libraries=[...selected.values()];
const mainJar=join(versionDir,version+".jar");libraries.push(mainJar);
const values={auth_player_name:"RimeTest",version_name:version,game_directory:dir,assets_root:join(mc,"assets"),assets_index_name:String(meta.assetIndex.id),auth_uuid:"a81bd7b24c4c490a91cfa048da9e642f",auth_access_token:"0",clientid:"0",auth_xuid:"0",user_type:"legacy",version_type:"RimeweaveTest"};
const args=meta.arguments.game.filter(x=>typeof x==="string").map(x=>x.replace(/\$\{([^}]+)\}/g,(_,key)=>{if(!(key in values))throw Error("Unexpected placeholder "+key);return values[key]}));
const debugPort=process.env.RIMEWEAVE_EXPERIMENT_DEBUG_TCP;
if(debugPort&&!/^\d+$/.test(debugPort))throw Error("Invalid debug port");
if(debugPort)args.push("--quickPlaySingleplayer","New World");
const debugArgs=debugPort?["-Drimeweave.debug.modid=mock","-Drimeweave.debug.port="+debugPort]:[];
const java=["-Xmx2G",...debugArgs,`-Djava.library.path=${join(dir,"natives")}`,`-Djna.tmpdir=${join(dir,"natives")}`,`-Dorg.lwjgl.system.SharedLibraryExtractPath=${join(dir,"natives")}`,`-Dio.netty.native.workdir=${join(dir,"natives")}`,"-Dminecraft.launcher.brand=rimeweave-test","-Dminecraft.launcher.version=1","-cp",libraries.join(delimiter),meta.mainClass,...args];
console.log("Launching isolated experimental Fabric 1.21.4 game directory:",dir);
const child=spawn("java",java,{cwd:dir,stdio:"inherit"});
child.on("exit",code=>{console.log("Minecraft exited",code);process.exitCode=code??1});
