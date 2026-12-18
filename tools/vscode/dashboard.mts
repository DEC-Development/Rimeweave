import * as vscode from "vscode";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";

interface Project {
  uri: string;
  name: string;
  id: string;
  version: string;
  mode: string;
  targets: string[];
  path: string;
  installed: boolean;
  error?: string;
}

function findCli(project: vscode.Uri): string | undefined {
  const cwd = dirname(project.fsPath);
  const local = join(cwd, "node_modules", "@dec-development", "rimeweave", "lib", "cli.mts");
  const parent = join(cwd, "..", "lib", "cli.mts");
  const folder = vscode.workspace.getWorkspaceFolder(project);
  if (existsSync(local)) return local;
  if (folder && join(folder.uri.fsPath, "example") === cwd && existsSync(parent)) return parent;
  return undefined;
}

async function projects(): Promise<Project[]> {
  const paths = await vscode.workspace.findFiles("**/rimeweave.json", "**/{node_modules,dist,.rimeweave}/**");
  return paths.map((uri) => {
    try {
      const config = JSON.parse(readFileSync(uri.fsPath, "utf8").replace(/^\uFEFF/, ""));
      return {
        uri: uri.toString(), name: String(config.name ?? config.id ?? "未命名项目"),
        id: String(config.id ?? "—"), version: String(config.version ?? "—"),
        mode: String(config.mode ?? "rules"), targets: Array.isArray(config.targets) ? config.targets.filter((t: unknown) => typeof t === "string") : [],
        path: vscode.workspace.asRelativePath(dirname(uri.fsPath)), installed: !!findCli(uri),
      };
    } catch (error) {
      return {uri:uri.toString(),name:"配置读取失败",id:"—",version:"—",mode:"—",targets:[],path:vscode.workspace.asRelativePath(dirname(uri.fsPath)),installed:false,error:String(error)};
    }
  });
}

let active: vscode.WebviewPanel | undefined;
export function openDashboard(context: vscode.ExtensionContext) {
  if (active) {active.reveal(); return;}
  const panel = vscode.window.createWebviewPanel("rimeweave.dashboard", "Rimeweave · 开发工作台", vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true });
  active = panel;
  const nonce = randomBytes(16).toString("hex");
  panel.webview.html = html(nonce);
  let selected = "";
  let running = false;
  let child: ReturnType<typeof spawn> | undefined;
  let disposed = false;
  async function refresh() {
    const list = await projects();
    if (!list.some((p) => p.uri === selected)) selected = list[0]?.uri ?? "";
    if (!disposed) panel.webview.postMessage({type:"projects",projects:list,selected});
  }
  const watcher = vscode.workspace.createFileSystemWatcher("**/rimeweave.json");
  const refreshWatch = [watcher.onDidChange(refresh),watcher.onDidCreate(refresh),watcher.onDidDelete(refresh),vscode.workspace.onDidChangeWorkspaceFolders(refresh)];
  panel.onDidDispose(() => {disposed = true;active = undefined;child?.kill();watcher.dispose();refreshWatch.forEach(x=>x.dispose());});
  panel.webview.onDidReceiveMessage(async (message: {type:string; value?:string; target?:string}) => {
    if (message.type === "ready" || message.type === "refresh") return refresh();
    if (message.type === "select") {selected = message.value ?? "";return refresh();}
    if (message.type === "create") return vscode.commands.executeCommand("rimeweave.create");
    const found = (await projects()).find((p)=>p.uri===selected);
    if (!found) return refresh();
    const uri = vscode.Uri.parse(found.uri);
    if (message.type === "profile") {
      if (running) return;
      const cli = findCli(uri);
      if (!cli) return vscode.window.showErrorMessage("请先在项目中安装 Rimeweave SDK。");
      if (found.mode !== "runtime") return vscode.window.showWarningMessage("性能分析需要运行时模式项目。");
      running = true;
      const profileProject = selected;
      panel.webview.postMessage({type:"profile-start"});
      child = spawn("node", [cli,"profile","10000"], {cwd:dirname(uri.fsPath)});
      let stdout = "", stderr = "";
      child.stdout?.on("data", (d:Buffer)=>stdout+=d.toString());
      child.stderr?.on("data", (d:Buffer)=>stderr+=d.toString());
      let sent = false;
      const finish=(result:unknown,error?:string)=>{if(sent)return;sent=true;running=false;child=undefined;if(!disposed)panel.webview.postMessage({type:"profile-result",result,error,project:profileProject});};
      child.on("error", error=>finish(null,error.message));
      child.on("close", code=>{
        if(code!==0)return finish(null,stderr || `进程退出，代码 ${code}`);
        try{const start=stdout.lastIndexOf("\n{");finish(JSON.parse(start<0?stdout:stdout.slice(start+1)));}catch{finish(null,"无法解析性能分析结果。\n"+stdout+stderr)}
      });
      return;
    }
    if (["debug","preview","check","watch","build","config","benchmark"].includes(message.type)) {
      return vscode.commands.executeCommand("rimeweave."+message.type,uri,message.target);
    }
  });
}

function html(nonce: string) {
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
:root{color-scheme:dark;--bg:#0b111d;--panel:#111a2a;--line:#263447;--muted:#8395ae;--text:#edf4ff;--blue:#77bfff;--cyan:#6de0d4;--violet:#b6a8ff}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:13px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}button,select{font:inherit}button{cursor:pointer}button:focus-visible,select:focus-visible{outline:2px solid var(--blue);outline-offset:2px}.shell{max-width:1390px;margin:auto;padding:32px 40px 60px}.top{display:flex;align-items:center;justify-content:space-between;gap:20px}.brand{display:flex;align-items:center;gap:12px}.mark{width:38px;height:38px;display:grid;place-items:center;color:#a5dfff;background:linear-gradient(145deg,#203f66,#18253c);border:1px solid #35597d;border-radius:11px;font-size:20px}.eyebrow{color:var(--blue);font-size:10px;letter-spacing:.16em;font-weight:700;text-transform:uppercase}.brand b{font-size:15px;letter-spacing:.02em}.header{display:flex;align-items:end;justify-content:space-between;gap:24px;margin:44px 0 24px}.header h1{font-size:30px;letter-spacing:-.035em;margin:6px 0 5px;font-weight:650}.header p{color:var(--muted);margin:0}.select{min-width:230px}.label{color:#9cb0c8;font-size:11px;font-weight:600;letter-spacing:.04em;margin-bottom:8px}.select select{width:100%;padding:11px 36px 11px 12px;background:#152135;color:var(--text);border:1px solid #34455b;border-radius:8px}.grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(280px,.9fr);gap:16px}.card{background:linear-gradient(135deg,#141f31,#101827);border:1px solid var(--line);border-radius:13px;overflow:hidden}.hero{padding:24px;position:relative;background:radial-gradient(ellipse at 90% -20%,#244667 0%,transparent 55%),linear-gradient(130deg,#15243a,#121a2a)}.cardhead{display:flex;align-items:start;justify-content:space-between;gap:16px}.card h2{font-size:15px;margin:0;font-weight:650}.sub{font-size:12px;color:var(--muted);margin-top:4px}.badge{display:inline-flex;align-items:center;gap:7px;padding:5px 9px;border-radius:20px;background:#17332f;border:1px solid #275349;color:#8ee4ce;font-size:11px;white-space:nowrap}.badge:before{content:'';width:6px;height:6px;background:#7be0bb;border-radius:50%}.badge.warn{background:#392f22;border-color:#604b2b;color:#f4c37f}.badge.warn:before{background:#f4c37f}.project-title{font-size:24px;font-weight:650;margin:25px 0 2px}.path{color:#96a9c0;overflow-wrap:anywhere}.meta{display:flex;gap:36px;margin-top:28px}.meta strong{display:block;font-size:14px;margin-top:3px;font-weight:600}.meta span{color:#8195ad;font-size:10px;letter-spacing:.08em;text-transform:uppercase}.quick{padding:23px}.quicklist{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:21px}.action{display:flex;align-items:center;text-align:left;gap:10px;padding:12px;background:#18263a;color:#e5eefc;border:1px solid #293a51;border-radius:8px}.action:hover{background:#223650;border-color:#496689}.ico{width:28px;height:28px;display:grid;place-items:center;border-radius:7px;background:#263d59;color:var(--blue);font-size:15px}.action small{display:block;font-size:10px;color:#8fa5bf}.section{margin-top:25px}.sectionhead{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}.sectionhead h2{font-size:15px;margin:0}.sectionhead span{color:var(--muted);font-size:11px}.targets{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.target{padding:16px;background:#121d2d;border:1px solid #28384c;border-radius:10px;min-width:0}.target-top{display:flex;align-items:center;justify-content:space-between;gap:5px}.target-name{font-weight:600}.dot{width:7px;height:7px;border-radius:50%;background:#83d8c4}.dot.off{background:#59697c}.target small{display:block;color:var(--muted);margin:6px 0 16px}.target button,.smallbtn{color:#c7def7;background:#1c2c41;border:1px solid #344a63;border-radius:7px;padding:7px 10px;font-size:11px}.target button:hover,.smallbtn:hover{background:#2a405d}.target button:disabled{opacity:.4;cursor:default}.profile{padding:22px}.profile-top{display:flex;align-items:center;justify-content:space-between;gap:15px}.profile-top .smallbtn{color:#0c1724;background:#9ed6ff;border:0;font-weight:700;padding:9px 13px}.profile-top .smallbtn:disabled{opacity:.45}.metricgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:20px}.metric{background:#101a29;border:1px solid #26364a;border-radius:8px;padding:14px}.metric b{font-size:20px;display:block;letter-spacing:-.03em;font-weight:650}.metric span{font-size:11px;color:var(--muted)}.chart{margin-top:17px;padding:15px;background:#101a29;border:1px solid #26364a;border-radius:8px}.chart-head{display:flex;justify-content:space-between;gap:12px;color:#9bb0c7;font-size:11px}.chart svg{display:block;width:100%;height:120px;margin-top:8px}.empty{margin-top:18px;padding:20px;text-align:center;border:1px dashed #34455b;border-radius:9px;color:var(--muted)}.detail{color:var(--muted);font-size:11px;margin-top:13px;overflow-wrap:anywhere}.error{color:#ffacac;white-space:pre-wrap}.foot{padding:18px 2px;color:#667c96;font-size:11px;display:flex;justify-content:space-between}.none{padding:44px;text-align:center}.none h2{margin:0 0 8px}.none p{color:var(--muted)}@media(max-width:850px){.shell{padding:24px}.grid{grid-template-columns:1fr}.targets{grid-template-columns:repeat(2,1fr)}}@media(max-width:520px){.header{align-items:start;flex-direction:column;margin-top:30px}.select{width:100%}.targets,.metricgrid{grid-template-columns:repeat(2,1fr)}.meta{gap:18px;flex-wrap:wrap}.foot{display:block}}
</style></head><body><div class="shell">
<div class="top"><div class="brand"><div class="mark">✳</div><div><div class="eyebrow">DEVELOPMENT TOOLKIT</div><b>Rimeweave · 霜织</b></div></div><button class="smallbtn" data-action="refresh">↻ 刷新</button></div>
<div class="header"><div><div class="eyebrow">WORKSPACE / OVERVIEW</div><h1>开发工作台</h1><p>项目、构建和调试，集中在一个地方。</p></div><div class="select"><div class="label">当前项目</div><select id="project" aria-label="当前项目"></select></div></div>
<div id="no-project" class="card none" hidden><h2>打开或创建一个项目</h2><p>在工作区中查找 rimeweave.json，或使用向导创建新项目。</p><button class="smallbtn" data-action="create">＋ 创建项目</button></div>
<div id="workspace" hidden><div class="grid"><section class="card hero"><div class="cardhead"><div><div class="eyebrow">ACTIVE PROJECT</div><h2>项目概览</h2></div><span id="status" class="badge"></span></div><div id="name" class="project-title"></div><div id="path" class="path"></div><div class="meta"><div><span>MOD ID</span><strong id="id"></strong></div><div><span>VERSION</span><strong id="version"></strong></div><div><span>MODE</span><strong id="mode"></strong></div></div></section>
<section class="card quick"><div class="cardhead"><div><h2>快捷操作</h2><div class="sub">从常用工作流开始</div></div><span style="color:#607d9f">⌘</span></div><div class="quicklist"><button class="action" data-action="debug"><span class="ico">⌁</span><span>断点调试<small>在模拟环境中运行</small></span></button><button class="action" data-action="preview"><span class="ico">▷</span><span>模拟运行<small>查看逻辑输出</small></span></button><button class="action" data-action="watch"><span class="ico">↻</span><span>热编译<small>监听源码更改</small></span></button><button class="action" data-action="config"><span class="ico">⚙</span><span>项目配置<small>编辑配置文件</small></span></button></div></section></div>
<div class="section"><div class="sectionhead"><h2>构建目标</h2><span>状态来自项目配置</span></div><div class="targets" id="targets"></div></div>
<div class="section card profile"><div class="profile-top"><div><h2>性能分析</h2><div class="sub">Node 模拟环境 · 10,000 ticks · 单玩家</div></div><button class="smallbtn" id="profile" data-action="profile">运行分析 ↗</button></div><div id="profile-content" class="empty">运行分析后，在这里查看本次测量结果。</div><div class="detail">回调耗时来自本机模拟运行，不能代表游戏内或其他设备的性能。 <button class="smallbtn" data-action="benchmark">运行 QuickJS 基准 ↗</button> <span>固定样例，结果显示在任务终端</span></div></div></div>
<div class="foot"><span>RIMEWEAVE DEVELOPMENT TOOLKIT</span><span>为 Minecraft 模组开发而构建</span></div></div>
<script nonce="${nonce}">
const vscode=acquireVsCodeApi();let all=[],selected='',result=null,profiling=false;
const $=id=>document.getElementById(id),send=(type,extra={})=>vscode.postMessage({type,...extra});
const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function chart(samples){if(!Array.isArray(samples)||!samples.length)return '<div class=\"empty\">本次没有可绘制的回调采样。</div>';const a=samples.filter(x=>Number.isFinite(x.tick)&&Number.isFinite(x.durationMs));if(!a.length)return '';const max=Math.max(...a.map(x=>x.durationMs),0.000001),first=a[0].tick,last=a[a.length-1].tick;const points=a.map((x,i)=>{let h=last===first?i/Math.max(a.length-1,1):(x.tick-first)/(last-first);return (20+h*760)+','+(104-x.durationMs/max*84)}).join(' ');return '<div class=\"chart\"><div class=\"chart-head\"><span>回调耗时采样 · 毫秒</span><span>最多 100 个采样 · 峰值 '+max.toFixed(3)+' ms</span></div><svg viewBox=\"0 0 800 120\" preserveAspectRatio=\"none\" aria-label=\"回调耗时采样曲线\"><path d=\"M20 104H780 M20 62H780 M20 20H780\" stroke=\"#263b53\" fill=\"none\"/><polyline points=\"'+points+'\" stroke=\"#78caff\" stroke-width=\"2\" vector-effect=\"non-scaling-stroke\" fill=\"none\"/></svg><div class=\"chart-head\"><span>tick '+first+'</span><span>tick '+last+'</span></div></div>'}function render(){const p=all.find(x=>x.uri===selected);$('no-project').hidden=!!p;$('workspace').hidden=!p;$('project').innerHTML=all.length?all.map(x=>'<option value="'+safe(x.uri)+'" '+(x.uri===selected?'selected':'')+'>'+safe(x.name)+'</option>').join(''):'<option>未找到项目</option>';if(!p)return;
$('name').textContent=p.name;$('path').textContent=p.path;$('id').textContent=p.id;$('version').textContent=p.version;$('mode').textContent=p.mode==='runtime'?'运行时':p.mode==='rules'?'规则':p.mode;$('status').textContent=p.error?'配置错误':p.installed?'SDK 已连接':'等待安装 SDK';$('status').className='badge'+(p.installed&&!p.error?'':' warn');
const names={fabric:['Fabric','Java Edition'],neoforge:['NeoForge','Java Edition'],bedrock:['Bedrock','国际基岩版'],netease:['网易 ModSDK','中国版']};$('targets').innerHTML=Object.keys(names).map(t=>'<div class="target"><div class="target-top"><span class="target-name">'+names[t][0]+'</span><span class="dot '+(p.targets.includes(t)&&!(p.mode==='runtime'&&t==='netease')?'':'off')+'"></span></div><small>'+names[t][1]+' · '+(p.mode==='runtime'&&t==='netease'?'运行时未接入':p.targets.includes(t)?'已配置':'未配置')+'</small><button data-action="build" data-target="'+t+'" '+(!p.installed||(p.mode==='runtime'&&t==='netease')?'disabled':'')+'>构建目标 →</button></div>').join('');
$('profile').disabled=profiling||!p.installed||p.mode!=='runtime';$('profile').textContent=profiling?'正在分析…':'运行分析 ↗';let box=$('profile-content');if(result&&result.project===selected){if(result.error){box.className='empty error';box.textContent=result.error}else{let r=result.value;box.className='';const number=(v,d=3)=>Number(v).toFixed(d);box.innerHTML='<div class="metricgrid"><div class="metric"><b>'+safe(r.callbacks)+'</b><span>回调次数</span></div><div class="metric"><b>'+number(r.meanCallbackMs)+'</b><span>平均耗时 / ms</span></div><div class="metric"><b>'+number(r.p95CallbackMs)+'</b><span>P95 耗时 / ms</span></div><div class="metric"><b>'+number(r.maxCallbackMs)+'</b><span>最大耗时 / ms</span></div></div><div class="detail">'+safe(r.environment)+' · '+safe(r.ticks)+' ticks · 总回调耗时 '+number(r.totalCallbackMs)+' ms · API 调用 '+safe(JSON.stringify(r.apiCalls))+'</div>'+chart(r.callbackSamples)}}else{box.className='empty';box.textContent=p.mode!=='runtime'?'性能分析适用于运行时模式项目。':'运行分析后，在这里查看本次测量结果。'}}
$('project').addEventListener('change',e=>{selected=e.target.value;result=null;send('select',{value:selected});render()});document.addEventListener('click',e=>{const button=e.target.closest('[data-action]');if(button&&!button.disabled)send(button.dataset.action,{target:button.dataset.target})});window.addEventListener('message',e=>{const m=e.data;if(m.type==='projects'){all=m.projects;selected=m.selected;render()}if(m.type==='profile-start'){profiling=true;result=null;render()}if(m.type==='profile-result'){profiling=false;result={project:m.project,value:m.result,error:m.error};render()}});send('ready');
</script></body></html>`;
}
