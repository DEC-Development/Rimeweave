import { skins } from "../../../../sdk/render/skins.mts";
import { blockTextures } from "../content/block-textures.mts";
import { installedPack } from "../content/vanilla-pack.mts";
import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import { compiledExpression } from "../../../compiler/particles/expression.mts";
import { serializeBedrockParticle } from "../../../compiler/particles/registry.mts";
import { compareVersions } from "../../../project/versions.mts";
import { bedrockVersion } from "../version.mts";

export function bedrockSurfaces(c: Config) {
  const files: Files = {};
  const { table, sheets } = blockTextures(bedrockVersion(c), installedPack(c.root, bedrockVersion(c)));
  const prefix = c.id + "_RP/",
    id = c.id + ":rw_surface",
    texture = "textures/" + c.id + "/rw_surface";
  const variable = (name: string) => compiledExpression({ kind: "variable", name });
  // Single opaque white texel. All color and size information comes from the current frame.
  files[prefix + texture + ".png"] = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==",
    "base64",
  );
  function emit(id: string, texture: string) {
    files[prefix + "particles/" + id.replace(":", "_") + ".particle.json"] = serializeBedrockParticle({
      id,
      document: {
        format_version: compareVersions(bedrockVersion(c), "1.26.10") >= 0 ? "1.26.10" : "1.10.0",
        particle_effect: {
          description: { identifier: id, basic_render_parameters: { material: "particles_alpha", texture } },
          components: {
            "minecraft:emitter_rate_instant": { num_particles: 1 },
            "minecraft:emitter_lifetime_once": { active_time: 0.05 },
            "minecraft:emitter_shape_point": {},
            "minecraft:particle_initial_speed": 0,
            "minecraft:particle_initial_spin": { rotation: variable("roll"), rotation_rate: 0 },
            "minecraft:particle_lifetime_expression": { max_lifetime: variable("life") },
            "minecraft:particle_appearance_billboard": {
              size: [variable("half_width"), variable("half_height")],
              facing_camera_mode: "direction_z",
              direction: {
                mode: "custom",
                custom_direction: [variable("nx"), variable("ny"), variable("nz")],
              },
              uv: {
                texture_width: 1,
                texture_height: 1,
                uv: [variable("u"), variable("v")],
                uv_size: [variable("du"), variable("dv")],
              },
            },
            "minecraft:particle_appearance_tinting": {
              color: [variable("red"), variable("green"), variable("blue"), 1],
            },
          },
        },
      },
    });
  }
  emit(id, texture);
  for (const name of new Set(Object.values(table).flat()))
    if (name) emit(id + "_" + name, "textures/blocks/" + name);
  for (const [key, path] of Object.entries(skins)) {
    const name = "skin_" + key;
    emit(id + "_" + name, "textures/entity/" + path);
    table["@" + key] = Array(6).fill(name);
  }
  return {
    files,
    operation: bedrockRenderOperation,
    table: JSON.stringify(table),
    sheets: JSON.stringify(sheets),
  };
}

const bedrockRenderOperation = `
    case "player.render":{
      const {center,right,tiles,ttl}=a;
      const dimension=player.dimension.id;
      streamSurface(JSON.stringify([player.id,a.surface]),JSON.stringify([dimension,center,right,ttl]),tiles,ttl,(tile,seconds)=>{
        const [x,y,width,height,color,block,face,u=0,v=0,s=1,t=1,z=0,rx=1,ry=0,rz=0,ux=0,uy=1,uz=0]=tile;
        const ax=right.x*rx+right.z*rz,az=right.z*rx-right.x*rz;
        const bx=right.x*ux+right.z*uz,bz=right.z*ux-right.x*uz;
        let nx=ry*bz-az*uy,ny=az*bx-ax*bz,nz=ax*uy-ry*bx;
        // At a horizontal face the world-up projection vanishes. Use the
        // face tangent to select a stable billboard basis instead.
        const pole=nx*nx+nz*nz<1e-10;
        if(pole){nx=-.0001*ny*bx;nz=-.0001*ny*bz;}
        const name=surfaceTextures[block]?.[face];
        const light=face===3 ? 1 : face===2 ? .5 : face<2 ? .72 : .86;
        const sheet=surfaceSheets[name], frames=sheet?.count??1;
        const frame=sheet?Math.floor(nativeSystem.currentTick/sheet.ticks)%frames:0;
        const water=name==="water_flow_grey"||name==="water_still_grey";
        const map=new MolangVariableMap();
        map.setFloat("variable.life",seconds);
        map.setFloat("variable.half_width",width/2);
        map.setFloat("variable.half_height",height/2);
        map.setFloat("variable.nx",nx);
        map.setFloat("variable.ny",ny);
        map.setFloat("variable.nz",nz);
        map.setFloat("variable.roll",pole?0:Math.atan2(ry,uy)*180/Math.PI);
        map.setFloat("variable.u",name?u:0);
        map.setFloat("variable.v",name?(frame+v)/frames:0);
        map.setFloat("variable.du",name?Math.max(1/4096,s-u):1);
        map.setFloat("variable.dv",name?Math.max(1/4096,t-v)/frames:1);
        map.setFloat("variable.red",name?light*(water ? .25 : 1):((color>>16)&255)/255);
        map.setFloat("variable.green",name?light*(water ? .55 : 1):((color>>8)&255)/255);
        map.setFloat("variable.blue",name?light:(color&255)/255);
        player.spawnParticle("__RIMEWEAVE_MOD_ID__"+":rw_surface"+(name?"_"+name:""),
          {x:center.x+right.x*x+right.z*z,y:center.y+y,z:center.z+right.z*x-right.x*z},map);
      },()=>nativeWorld.getEntity(a.id)?.dimension.id===dimension);
      return;
    }`;

export const bedrockCaptureOperation = `
      case "dimension.capture":{
        const {origin,width,depth,start,count}=a, blocks=[];
        for(let i=start;i<start+count;i++){
          const p={x:origin.x+i%width,y:origin.y+Math.floor(i/width/depth),z:origin.z+Math.floor(i/width)%depth};
          try{
            const block=dim.getBlock(p);
            blocks.push(!block||block.isAir?null:block.typeId);
          }catch(error){
            if(!/UnloadedChunk|OutOfWorldBoundaries/.test(error.name))throw error;
            blocks.push(null);
          }
        }
        return blocks;
      }`;
