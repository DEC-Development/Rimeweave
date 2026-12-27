import {readFileSync,writeFileSync,existsSync,readdirSync,mkdirSync} from "node:fs";
import {join,dirname} from "node:path";
import {PNG} from "pngjs";
import {installedPack} from "../../../lib/platforms/bedrock/content/block-textures.mts";
export function textures(){
 const dir=".rimeweave/project",pack=installedPack(process.cwd(),"1.26.32");
 if(!pack)throw Error("Set RIMEWEAVE_BEDROCK_PACK to the local vanilla resource pack.");
 const patches=readdirSync(dirname(pack)).filter(n=>/^vanilla_\d+(\.\d+)+$/.test(n)).sort((a,b)=>b.localeCompare(a,"en",{numeric:true}));
 const roots=[...patches.map(n=>join(dirname(pack),n)),pack];
 const pages=JSON.parse(readFileSync(dir+"/web/pages.json"));
 const all=[...new Set(pages.flat())];
 if(all.length>64)throw Error("Web atlas overflow");
 const tint={leaves_spruce_opaque:[83,136,112],leaves_birch_opaque:[145,181,99],leaves_oak_opaque:[102,157,76]};
 const sources={};
 const imgs=all.map(name=>{
  const path=roots.map(r=>join(r,"textures/blocks",name+".png")).find(p=>existsSync(p));
  if(!path)throw Error("Missing vanilla block "+name);
  sources[name]=path;
  const png=PNG.sync.read(readFileSync(path));
  if(png.width!==16||png.height<16)throw Error("Expected vanilla resolution: "+path);
  return png;
 });
 function atlas(names,size){
  const sheet=new PNG({width:size*16,height:size*16});
  names.forEach((name,i)=>{
   const tile=imgs[all.indexOf(name)];
   for(let y=0;y<16;y++)for(let x=0;x<16;x++){
    const dest=((Math.floor(i/size)*16+y)*size*16+(i%size)*16+x)*4;
    const src=(y*16+x)*4;
    for(let j=0;j<3;j++)sheet.data[dest+j]=Math.round(tile.data[src+j]*(tint[name]?.[j]??255)/255);
    sheet.data[dest+3]=255;
   }
  });
  return PNG.sync.write(sheet);
 }
 mkdirSync(dir+"/assets/textures/block",{recursive:true});
 pages.forEach((page,i)=>writeFileSync(dir+"/assets/textures/block/sheet_"+i+".png",atlas(page,4)));
 writeFileSync(dir+"/web/atlas.png",atlas(all,8));
 writeFileSync(dir+"/web/sources.json",JSON.stringify(sources,null,2));
 console.log("Vanilla:",pack,all.length,"textures,",pages.length,"sheets");
}
