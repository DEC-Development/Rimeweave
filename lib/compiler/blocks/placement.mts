import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import { isJavaTarget } from "../../project/config.mts";
import type { VoxelBlock } from "../../../simulator/world.mts";

// Only explicitly placeable snapshots produce game commands. Never run them on join.
export function placementResources(c: Config, files: Files, declared: Set<string>) {
  const path = join(c.root,"assets","wiki","world.json");
  if (!existsSync(path)) return;
  const map = JSON.parse(readFileSync(path,"utf8").replace(/^\uFEFF/,""));
  if (map.placement !== true) return;
  if (map.version!==1 || !Array.isArray(map.blocks)) throw Error("Invalid placement map");
  const target=c.targets[0];
  const java=isJavaTarget(target);
  const prefix=java ? `data/${c.id}/function/` : (target==="netease"?"behavior_pack":c.id+"_BP")+`/functions/${c.id}/`;
  const groups=new Map<string,string[]>(), positions=new Set<string>();
  for (const {x,y,z,id,group="build"} of map.blocks as (VoxelBlock & {group?:string})[]) {
    if (![x,y,z].every(Number.isSafeInteger) || typeof group!=="string" || !/^[a-z][a-z0-9_]*$/.test(group) ||
        typeof id!=="string" || !/^([a-z0-9_.-]+):[a-z0-9_./-]+$/.test(id) ||
        (!id.startsWith("minecraft:") && !declared.has(id))) throw Error("Invalid placement at "+[x,y,z]);
    const pos=`~${x} ~${y} ~${z}`;
    if (positions.has(pos)) throw Error("Duplicate placement at "+pos);
    positions.add(pos);
    if (!groups.has(group)) groups.set(group,[]);
    groups.get(group)!.push(`setblock ${pos} ${id}`);
  }
  for (const [name,commands] of groups) {
    if (commands.length>60000) throw Error("Split the placement group into smaller sections: "+name);
    const calls=[];
    for(let i=0;i<commands.length;i+=4500) {
      const page=`place/${name}/${i/4500}`;
      files[prefix+page+".mcfunction"]=commands.slice(i,i+4500).join("\n")+"\n";
      calls.push("function "+c.id+(java?":":"/")+page);
    }
    files[prefix+"place/"+name+".mcfunction"]=calls.join("\n")+"\n";
  }
}
