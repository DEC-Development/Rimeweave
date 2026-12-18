import type {BlockDefinition, BlockStateValue, BlockBox} from "../../../sdk/block.mts";
export function validateBlockStates(block:BlockDefinition) {
  const states=Object.entries(block.states??{});
  let combinations=1;
  for(const [key,values] of states){
    if(!/^[a-z][a-z0-9_]*$/.test(key)||!Array.isArray(values)||values.length<2||new Set(values).size!==values.length||values.some(value=>typeof value!==typeof values[0]))throw Error("Invalid block state: "+block.id+"."+key);
    for(const value of values)if(typeof value==="string"?!/^[a-z0-9_]+$/.test(value):typeof value==="number"?!Number.isInteger(value)||value<0||value>32767:typeof value!=="boolean")throw Error("Invalid block state value: "+key);
    combinations*=values.length;
  }
  if(combinations>256)throw Error("Block state combinations exceed 256: "+block.id);
  for(const variant of block.variants??[]){if(!Object.keys(variant.when).length)throw Error("Variant must select a block state: "+block.id);for(const [key,value] of Object.entries(variant.when))if(!block.states?.[key]?.includes(value))throw Error("Unknown block variant state: "+key);}
  for(const box of [block.collision,block.selection])if(box&&(!validBox(box)))throw Error("Invalid block box: "+block.id);
  if(block.redstone&&(!Number.isInteger(block.redstone.output)||block.redstone.output<0||block.redstone.output>15))throw Error("Invalid redstone output: "+block.id);
}
function validBox(box:BlockBox){return box.from.length===3&&box.to.length===3&&box.from.every((v,i)=>Number.isFinite(v)&&v>=0&&box.to[i]<=16&&box.to[i]>v);}
export function blockCombinations(block:BlockDefinition){
  let combinations:Record<string,BlockStateValue>[]=[{}];
  for(const [key,values] of Object.entries(block.states??{}))combinations=combinations.flatMap(state=>values.map(value=>({...state,[key]:value})));
  return combinations.map(state=>({state,texture:[...block.variants??[]].reverse().find(variant=>Object.entries(variant.when).every(([key,value])=>state[key]===value))?.texture??block.texture}));
}
