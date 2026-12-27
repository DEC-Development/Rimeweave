import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import { discoverDeclarations } from "../../compiler/declarations.mts";
import { validateWorlds } from "../../compiler/worldgen.mts";
import { createGenerator } from "../../../sdk/worldgen.mts";
import { bakedStructures } from "../../platforms/structures/templates.mts";

/** Offline probe over the actual Bedrock planner, including generated structure shards. */
export async function worldPreview(c: Config, id?: string, seed = "winter-01") {
  const worlds = (await discoverDeclarations(c)).dimensions ?? [];
  validateWorlds(c.id, worlds);
  const w = id ? worlds.find((v) => v.id === id) : worlds[0];
  if (!w) throw Error("Unknown or missing dimension " + (id ?? ""));
  const g = createGenerator(w, seed),
    pieces = bakedStructures(c.root, w);
  const n = 512,
    side = n / 16,
    pixels = Buffer.alloc(n * n * 4);
  const counts = new Map<string, number>(),
    calls: number[] = [],
    times: number[] = [];
  const sites = new Map<string, { x: number; z: number; height: number; name: string }>();
  let points = 0,
    trees = 0,
    structures = 0,
    rock = 0;
  for (let cz = -side / 2; cz < side / 2; cz++)
    for (let cx = -side / 2; cx < side / 2; cx++) {
      const start = performance.now(),
        plan = [...g.plan(cx, cz)];
      times.push(performance.now() - start);
      calls.push(plan.length);
      const near = g.sites(cx, cz);
      for (const p of near)
        if (p.x >= -n / 2 && p.x < n / 2 && p.z >= -n / 2 && p.z < n / 2)
          sites.set(p.x + "," + p.z, { x: p.x, z: p.z, height: p.y, name: p.template.name });
      const offset = (x: number, z: number) => 4 * ((z + n / 2) * n + x + n / 2);
      for (let i = 0; i < 256; i++) {
        const x = cx * 16 + (i % 16),
          z = cz * 16 + (i >> 4);
        const col = g.column(x, z, near);
        counts.set(col.biome, 1 + (counts.get(col.biome) ?? 0));
        pixels.set(
          [col.height, w.biomes.findIndex((b) => b.id === col.biome), 0, plan.length],
          offset(x, z),
        );
      }
      for (const op of plan) {
        if (op.kind === "points") points += op.points.length;
        else if (op.kind === "fill")
          rock +=
            (1 + op.to[0] - op.from[0]) * (1 + op.to[1] - op.from[1]) * (1 + op.to[2] - op.from[2]);
        else {
          const bytes = Buffer.from(pieces[op.name]);
          const pos = bytes.indexOf("size") + 9,
            width = bytes.readInt32LE(pos);
          if (
            op.at[0] < cx * 16 ||
            op.at[2] < cz * 16 ||
            op.at[0] + width > cx * 16 + 16 ||
            op.at[2] + width > cz * 16 + 16
          )
            throw Error("Structure crosses owner chunk " + op.name);
          if (width < 16) {
            trees++;
            pixels[offset(op.at[0] + (width >> 1), op.at[2] + (width >> 1)) + 2] = 1;
          } else structures++;
        }
      }
    }
  function stats(a: number[]) {
    const sorted = [...a].sort((x, y) => x - y);
    return {
      mean: +(a.reduce((s, k) => s + k, 0) / a.length).toFixed(3),
      p95: +sorted[Math.ceil(0.95 * a.length) - 1].toFixed(3),
      max: +sorted.at(-1)!.toFixed(3),
    };
  }
  const report = {
    id: w.id,
    seed: w.terrain.seed ?? seed,
    sea: w.terrain.sea,
    chunks: calls.length,
    biomes: w.biomes.map((b) => b.id),
    coverage: Object.fromEntries(counts),
    planMs: stats(times),
    writes: stats(calls),
    points,
    rock,
    trees,
    structures,
    templates: Object.keys(pieces).length,
    sites: [...sites.values()],
  };
  const root = join(c.root, "dist", w.id);
  mkdirSync(join(c.root, "dist"), { recursive: true });
  writeFileSync(root + ".world.json", JSON.stringify(report, null, 2));
  const data = JSON.stringify(report).replaceAll("<", "\\u003c");
  const html = `<!doctype html><html lang="zh-CN"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Rimeweave · 维度预览</title>
<style>
body{margin:3vw auto;max-width:1100px;padding:0 3vw;background:#0c181f;color:#def1f1;font:15px/1.7 system-ui,"Microsoft YaHei",sans-serif}header,nav{display:flex;gap:12px;align-items:center;flex-wrap:wrap}main{display:grid;grid-template-columns:1.6fr 1fr;gap:3vw}section{min-width:0}canvas{width:100%;image-rendering:pixelated;cursor:crosshair}button{background:transparent;color:#a7c8c9;border:1px solid #42616c;border-radius:4px;padding:8px 14px;cursor:pointer}button.active{background:#b7e2da;color:#102224}h1{font-size:32px;margin:0}h2{font-weight:500;font-size:19px;margin:0}small,p{color:#9db9bf}nav{margin:20px 0}aside{border-top:1px solid #37505b;padding-top:15px}b{color:#f7d081;font-weight:600}#info{min-height:32px}label{display:block;cursor:pointer;margin:8px 0}label i{display:inline-block;height:10px;margin-right:10px}label span{float:right}#detail{background:#162934;padding:15px;margin:20px 0} @media(max-width:720px){main{display:block}} </style>
<header><h1 id="title"></h1><small id="meta"></small></header>
<nav><button class="active">地形与水系</button><button>逻辑群系</button><button>写入压力</button><label><input id="marks" type="checkbox" checked>结构与植被</label></nav>
<main><section><canvas id="map" width=512 height=512></canvas><div id="info"></div><small>金色方框为遗迹，深色点为小型结构，白色十字为返回门位置。点击地图可查看最近的遗迹。</small></section>
<aside><h2>群系分布</h2><div id="legend"></div><div id="detail"></div><h2>每区块生成开销</h2><p id="perf"></p><small>基于实际 TS 生成计划。写入压力从冷色到暖色递增。计时只覆盖 Node 端生成计划，不含游戏放置、光照和网络同步。</small></aside></main>
<script>
const R=${data},buf=atob("${pixels.toString("base64")}"),$=id=>document.getElementById(id),at=(i,k)=>buf.charCodeAt(i*4+k);
const colors=['#e6f3f6','#a1bcc3','#548a79','#5fb9cc','#ac9264','#295476','#6a97ac','#b390bf'];
let mode=0,filter=-1;
$('title').textContent=R.id+'   /   世界预览';$('meta').textContent='Seed '+R.seed+'    ·    512 × 512    ·    '+R.chunks+' 区块';
$('perf').textContent='平均 '+R.writes.mean+' 次写入，P95 为 '+R.writes.p95+' 次。平均规划 '+R.planMs.mean+' ms，P95 为 '+R.planMs.p95+' ms。';
$('detail').textContent=R.sites.length+' 处大型结构，'+R.trees+' 个小型结构，'+R.templates+' 份预编译模板切片。';
R.biomes.forEach((name,i)=>{const label=document.createElement('label'),n=(R.coverage[name]||0)*100/262144;label.innerHTML='<i style="background:'+colors[i%8]+';width:'+(n*2+8)+'px"></i>'+name+'<span>'+n.toFixed(1)+'%</span>';label.onclick=()=>{filter=filter===i?-1:i;draw()};$('legend').appendChild(label)});
const ctx=$('map').getContext('2d');
function draw(){
 const image=ctx.createImageData(512,512);
 for(let i=0;i<262144;i++){
   const h=at(i,0),b=at(i,1),t=Math.max(0,Math.min(1,(h-R.sea)/55)),v=at(i,3)/R.writes.max;
   const shade=Math.max(.48,Math.min(1.4,1+((i%512>0?at(i-1,0)-h:0)+(i>=512?at(i-512,0)-h:0))*.12));
   const rgb=mode===2?[35+216*v,155-54*v,191-121*v]:mode===1?colors[b%8].slice(1).match(/../g).map(c=>parseInt(c,16)):h<R.sea?[29,71+h*.4,117+h*.5]:[59+190*t,115+139*t,99+156*t].map(c=>shade*c);
   image.data.set([...rgb.map(c=>c*(filter!==-1&&filter!==b ? .2 : 1)),255],4*i);
 }
 ctx.putImageData(image,0,0);
 if($('marks').checked){
   ctx.fillStyle='#0d2723';for(let i=0;i<262144;i++)if(at(i,2))ctx.fillRect(i%512,Math.floor(i/512),2,2);
   ctx.strokeStyle='#ffc962';for(const p of R.sites)ctx.strokeRect(p.x+251.5,p.z+251.5,10,10);
   if(${!!w.portal}){ctx.fillStyle='white';ctx.fillRect(259,264,11,1);ctx.fillRect(264,259,1,11)}
 }
}
document.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{mode=i;filter=-1;document.querySelectorAll('button').forEach((c,j)=>c.classList.toggle('active',i===j));draw()});
$('marks').onchange=draw;
function xy(e){const r=$('map').getBoundingClientRect();return [Math.floor((e.clientX-r.left)*512/r.width),Math.floor((e.clientY-r.top)*512/r.height)]}
$('map').onmousemove=e=>{const [x,z]=xy(e),i=z*512+x;$('info').textContent='X '+(x-256)+'　Z '+(z-256)+'　高度 '+at(i,0)+'　'+R.biomes[at(i,1)]+'　'+at(i,3)+' 次写入'};
$('map').onclick=e=>{const [x,z]=xy(e);const d=a=>Math.hypot(a.x+256-x,a.z+256-z),p=R.sites.slice().sort((a,b)=>d(a)-d(b))[0];if(p)$('detail').textContent=p.name+'   ·   X '+p.x+'   Y '+p.height+'   Z '+p.z};draw();
</script></html>`;
  writeFileSync(root + ".world.html", html);
  return root + ".world.html";
}
