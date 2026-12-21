import type { Vector3 } from "../sdk/game.mts";

export interface VoxelBlock extends Vector3 { readonly id: string }
export interface VoxelHit {
  readonly block: VoxelBlock;
  readonly normal: Vector3;
  readonly distance: number;
}
const air = "minecraft:air";
const axes = ["x","y","z"] as const;
const key = (x:number,y:number,z:number) => `${x},${y},${z}`;
function finite(point: Vector3) {
  if (!axes.every(a => Number.isFinite(point[a]) && Math.abs(point[a]) < Number.MAX_SAFE_INTEGER))
    throw new RangeError("Invalid voxel position");
}

/** Sparse integer cells. A shape filter may ignore decorative blocks for movement. */
export class VoxelWorld {
  #cells = new Map<string,VoxelBlock>();
  constructor(blocks: Iterable<VoxelBlock> = []) {
    for (const b of blocks) this.setBlock(b.x,b.y,b.z,b.id);
  }
  getBlock(x:number,y:number,z:number):string {
    return this.#cells.get(key(x,y,z))?.id ?? air;
  }
  setBlock(x:number,y:number,z:number,id:string):void {
    if (![x,y,z].every(Number.isSafeInteger) || typeof id !== "string" || !id.trim())
      throw new TypeError("Expected integer voxel coordinates and a block id");
    if (id === air) this.#cells.delete(key(x,y,z));
    else this.#cells.set(key(x,y,z),Object.freeze({x,y,z,id}));
  }
  blocks():IterableIterator<VoxelBlock> { return this.#cells.values(); }
  snapshot():VoxelBlock[] { return Array.from(this.blocks(), b=>({...b})); }
  load(blocks:Iterable<VoxelBlock>):void { this.#cells = new VoxelWorld(blocks).#cells; }

  /** Half-open bounds: touching the floor does not count as penetration. */
  collides(min:Vector3,max:Vector3,solid?:(block:VoxelBlock)=>boolean):boolean {
    finite(min); finite(max);
    if(axes.some(a=>max[a]<=min[a])) return false;
    for(let y=Math.floor(min.y);y<max.y;y++)
      for(let z=Math.floor(min.z);z<max.z;z++)
        for(let x=Math.floor(min.x);x<max.x;x++){
          const block=this.#cells.get(key(x,y,z));
          if(block && (!solid || solid(block))) return true;
        }
    return false;
  }

  /** Traverse the grid in world-distance order, advancing tied axes together at corners. */
  raycast(origin:Vector3,direction:Vector3,maxDistance=8,accept?:(block:VoxelBlock)=>boolean):VoxelHit|undefined {
    finite(origin);
    const length=Math.hypot(direction.x,direction.y,direction.z);
    if(!length || !Number.isFinite(length) || !Number.isFinite(maxDistance) || maxDistance<0 || !this.#cells.size) return;
    const pos=axes.map(a=>Math.floor(origin[a]));
    const step=axes.map(a=>Math.sign(direction[a]));
    const delta=axes.map(a=>length/Math.abs(direction[a]));
    const next=axes.map((a,i)=>step[i]===0 ? Infinity :
      (step[i]>0 ? pos[i]+1-origin[a] : origin[a]-pos[i])*delta[i]);
    let distance=0, normal={x:0,y:0,z:0};
    while(distance<=maxDistance){
      const block=this.#cells.get(key(pos[0],pos[1],pos[2]));
      if(block && (!accept || accept(block))) return {block,normal,distance};
      distance=Math.min(...next);
      if(distance>maxDistance) break;
      normal={x:0,y:0,z:0};
      normal[axes[next.indexOf(distance)]]=-step[next.indexOf(distance)];
      for(let i=0;i<3;i++) if(next[i]===distance){
        pos[i]+=step[i];
        next[i]+=delta[i];
      }
    }
  }
}
