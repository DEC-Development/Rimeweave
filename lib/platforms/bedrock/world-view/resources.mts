import {readFileSync} from "node:fs";
import {join} from "node:path";
import type {Files} from "../../../build/artifacts.mts";
import {fields} from "./fields.mts";

// Internal render primitives are not part of the project's entity registry.
export function emitWorldView(namespace:string, files:Files){
 const identifier=namespace+":rw_world_view";
 const bp=namespace+"_BP/entities/rw_world_view.json";
 const rp=namespace+"_RP/";
 if(files[bp])throw Error("Reserved world view entity: "+identifier);
 const template=(name:string)=>readFileSync(join(import.meta.dirname,name),"utf8").replaceAll("__namespace__",namespace);
 const properties=Object.fromEntries([...fields,"eye_xy"].map(key=>[namespace+":rw_view_"+key,{type:"int",range:[0,16777215],default:0,client_sync:true}]));
 files[bp]=JSON.stringify({format_version:"1.21.60","minecraft:entity":{description:{identifier,is_spawnable:false,is_summonable:false,properties},components:{"minecraft:physics":{has_gravity:false,has_collision:false},"minecraft:collision_box":{width:0.05,height:0.05},"minecraft:pushable":{is_pushable:false,is_pushable_by_piston:false}}}});
 const client=JSON.parse(template("wall.json"));
 const description=client["minecraft:client_entity"].description;
 description.materials={default:"entity_beam"};
 description.geometry={default:`geometry.${namespace}.rw_world_view`};
 description.animations={projection:`animation.${namespace}.rw_world_view.project`};
 description.scripts.animate=["projection"];
 files[rp+"entity/rw_world_view.entity.json"]=JSON.stringify(client);
 files[rp+"animations/rw_world_view.json"]=template("projection.json");
 files[rp+"models/entity/rw_world_view.geo.json"]=template("window.geo.json");
 files[rp+"render_controllers/rw_world_view.json"]=template("controllers.json");
 for(const name of ["sky.png","water.png"])files[rp+`textures/${namespace}/rw_world_view/`+name]=readFileSync(join(import.meta.dirname,name));
}
