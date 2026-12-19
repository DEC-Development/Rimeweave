import * as vscode from "vscode";
import { dirname, join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { designAgent, selectAgent } from "./design.mts";
import { resolveProjectCli } from "./project-cli.mts";

type Project = { uri: string; name: string; id: string; mode: string; targets: string[]; installed: boolean; design?: ReturnType<typeof designAgent>; error?: string };
type Launch = { name: string; target: string };

/** Recognise generated task names first; retain other user launch configurations as-is. */
export function launchTarget(c: { name?: string; type?: string; preLaunchTask?: unknown }): string {
  const hint = (String(c.preLaunchTask ?? "") + " " + String(c.name ?? "")).toLowerCase();
  if (hint.includes("neoforge")) return "neoforge";
  if (hint.includes("forge")) return "forge";
  if (hint.includes("levilamina")) return "levilamina";
  if (hint.includes("fabric")) return "fabric";
  if (hint.includes("netease") || hint.includes("网易")) return "netease";
  if (c.type === "minecraft-js" || hint.includes("bedrock") || hint.includes("基岩")) return "bedrock";
  return "other";
}

export class Sidebar implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private selected = "";
  private subscriptions: vscode.Disposable[] = [];
  private sessions = new Map<string, vscode.DebugSession>();
  constructor(context: vscode.ExtensionContext) {
    if (vscode.debug.activeDebugSession) this.sessions.set(vscode.debug.activeDebugSession.id, vscode.debug.activeDebugSession);
    const watcher = vscode.workspace.createFileSystemWatcher("**/rimeweave.json");
    this.subscriptions.push(watcher, watcher.onDidChange(() => void this.refresh()), watcher.onDidCreate(() => void this.refresh()),
      watcher.onDidDelete(() => void this.refresh()), vscode.workspace.onDidChangeWorkspaceFolders(() => void this.refresh()),
      vscode.debug.onDidStartDebugSession(s => { this.sessions.set(s.id, s); void this.refresh(); }),
      vscode.debug.onDidTerminateDebugSession(s => { this.sessions.delete(s.id); void this.refresh(); }),
      vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration("launch")) void this.refresh(); }));
    context.subscriptions.push({ dispose: () => this.dispose() });
  }
  dispose() { this.subscriptions.forEach(s => s.dispose()); }
  private cli(uri: vscode.Uri) {
    return resolveProjectCli(dirname(uri.fsPath));
  }
  private async projects(): Promise<Project[]> {
    const files = await vscode.workspace.findFiles("**/rimeweave.json", "**/{node_modules,dist,.rimeweave}/**");
    return files.map(uri => {
      try {
        const c = JSON.parse(readFileSync(uri.fsPath, "utf8").replace(/^\uFEFF/, ""));
        return {uri: uri.toString(), name: String(c.name ?? c.id ?? "未命名"), id: String(c.id ?? ""), mode: String(c.mode ?? "rules"), targets: Array.isArray(c.targets) ? c.targets.filter((x: unknown) => typeof x === "string") : [], installed: !!this.cli(uri), design: c.entry === "design" ? designAgent(dirname(uri.fsPath)) : undefined};
      } catch (e) { return {uri: uri.toString(), name: "配置错误", id: "", mode: "", targets: [], installed: false, error: String(e)}; }
    });
  }
  async refresh() {
    if (!this.view) return;
    const projects = await this.projects();
    if (!projects.some(p => p.uri === this.selected)) this.selected = projects[0]?.uri ?? "";
    const selected = projects.find(p => p.uri === this.selected);
    const uri = selected ? vscode.Uri.parse(selected.uri) : undefined;
    const folder = uri ? vscode.workspace.getWorkspaceFolder(uri) : undefined;
    const cwd = uri ? dirname(uri.fsPath) : undefined;
    const sessions = [...this.sessions.values()].filter(s => cwd && (s.configuration.cwd === cwd || s.workspaceFolder?.uri.fsPath === cwd)).map(s => ({id: s.id, name: s.name}));
    const configs: Launch[] = folder && cwd === folder.uri.fsPath ? (vscode.workspace.getConfiguration("launch", folder.uri).get<vscode.DebugConfiguration[]>("configurations") ?? [])
      .filter(c => typeof c.name === "string" && c.rimeweave !== true).map(c => ({name: String(c.name), target: launchTarget(c)})) : [];
    await this.view.webview.postMessage({type: "state", projects, selected: this.selected, sessions, configs});
  }
  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    view.webview.options = {enableScripts: true};
    view.webview.html = markup(randomBytes(16).toString("hex"));
    view.onDidDispose(() => { if (this.view === view) this.view = undefined; });
    view.webview.onDidReceiveMessage(async (msg: {type: string; value?: string; target?: string}) => {
      if (msg.type === "ready" || msg.type === "refresh") return this.refresh();
      if (msg.type === "select") { this.selected = msg.value ?? ""; return this.refresh(); }
      if (msg.type === "create") return vscode.commands.executeCommand("rimeweave.create");
      if (msg.type === "configureLaunch") return vscode.commands.executeCommand("workbench.action.debug.configure");
      if (!vscode.workspace.isTrusted) return;
      const project = (await this.projects()).find(p => p.uri === this.selected);
      if (!project) return;
      const uri = vscode.Uri.parse(project.uri), cwd = dirname(uri.fsPath);
      if (msg.type === "agent" && project.design && msg.value) {
        selectAgent(cwd,msg.value);
        return this.refresh();
      }
      if (msg.type === "generate" && project.design)
        return vscode.commands.executeCommand("rimeweave.generate",uri);
      if (msg.type === "run" && msg.value) return vscode.commands.executeCommand("rimeweave.debug", uri, undefined, msg.value);
      if (msg.type === "stop") {
        const session = msg.value ? this.sessions.get(msg.value) : undefined;
        if (session && (session.configuration.cwd === cwd || session.workspaceFolder?.uri.fsPath === cwd)) return vscode.debug.stopDebugging(session);
        return;
      }
      if (["check", "watch", "build", "config", "benchmark", "hud-preview"].includes(msg.type))
        return vscode.commands.executeCommand("rimeweave." + msg.type, uri, msg.target === "other" || !msg.target ? undefined : msg.target);
    });
  }
}

function markup(nonce: string) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;padding:0 0 24px;background:var(--vscode-sideBar-background);color:var(--vscode-sideBar-foreground,var(--vscode-foreground));font:var(--vscode-font-weight,400) var(--vscode-font-size,13px)/1.4 var(--vscode-font-family);color-scheme:light dark}button,select{font:inherit;color:inherit}button{border:0;background:transparent;cursor:pointer}button:focus-visible,select:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}button:disabled{opacity:.48;cursor:default}svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}.panel{padding:8px 0}.heading{font-weight:600;display:flex;align-items:center;justify-content:space-between;min-height:25px;padding:0 14px}.heading-actions{display:flex;align-items:center;gap:1px}.icon-button{width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;border-radius:4px}.icon-button:hover,.tool:hover{background:var(--vscode-toolbar-hoverBackground)}.muted{color:var(--vscode-descriptionForeground);padding:2px 14px}.project{margin:0 14px 8px;width:calc(100% - 28px);padding:3px 5px;background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);border:1px solid var(--vscode-dropdown-border,transparent)}.row{width:100%;height:28px;display:flex;align-items:center;gap:9px;padding:0 14px;text-align:left;min-width:0}.row .label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.row .detail{font-size:.9em;color:var(--vscode-descriptionForeground);white-space:nowrap}.row:hover:not(:disabled){background:var(--vscode-list-hoverBackground)}.row.selected{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}.row.selected .detail{color:inherit;opacity:.8}.session{display:flex;align-items:center;padding:0 10px 0 14px;gap:9px;min-height:28px}.session span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));padding:0 8px}.tool{min-width:0;display:flex;align-items:center;gap:9px;text-align:left;min-height:30px;padding:3px 6px;border-radius:3px}.tool span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.error{padding:3px 14px;color:var(--vscode-errorForeground)}[hidden]{display:none!important}@media(max-width:185px){.tools{grid-template-columns:1fr}.detail{display:none}}
</style></head><body><svg aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><symbol id="game" viewBox="0 0 16 16"><rect x="2" y="2.5" width="12" height="9" rx="1"/><path d="M6 14h4M8 11.5V14"/></symbol><symbol id="bed" viewBox="0 0 16 16"><rect x="3" y="1.5" width="10" height="13" rx="1.5"/><path d="M7 12.5h2"/></symbol><symbol id="play" viewBox="0 0 16 16"><path d="m5 3 7 5-7 5z"/></symbol><symbol id="stop" viewBox="0 0 16 16"><rect x="4" y="4" width="8" height="8" rx=".5"/></symbol><symbol id="build" viewBox="0 0 16 16"><path d="m3 6 5-3 5 3v6l-5 2-5-2zM3 6l5 3 5-3M8 9v5"/></symbol><symbol id="check" viewBox="0 0 16 16"><path d="m3 8 3 3 7-7"/></symbol><symbol id="watch" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M8 4.5V8l2.5 1.5"/></symbol><symbol id="chart" viewBox="0 0 16 16"><path d="M2 11h3l2-6 2.5 7L11 8h3"/></symbol><symbol id="gear" viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v1.2M8 13.3v1.2M1.5 8h1.2M13.3 8h1.2M3.4 3.4l.9.9m7.4 7.4.9.9m0-9.2-.9.9m-7.4 7.4-.9.9"/><circle cx="8" cy="8" r="5.1"/></symbol><symbol id="plus" viewBox="0 0 16 16"><path d="M8 3v10M3 8h10"/></symbol></svg>
<div id="empty" hidden><div class="panel"><div class="muted">工作区没有 Rimeweave 项目</div><button class="row" data-action="create"><svg><use href="#plus"/></svg>创建项目</button></div></div>
<div id="workspace" hidden><select id="project" class="project" aria-label="项目" hidden></select><div id="error" class="error" hidden></div>
<section class="panel" id="design" hidden>
<div class="heading"><label for="agent">Markdown 玩法</label></div>
<select class="project" id="agent" aria-label="编译 Agent"></select>
<button class="row tool" data-action="generate" title="忽略当前缓存，重新生成并检查脚本"><svg><use href="#build"/></svg><span class="label">重新生成脚本</span></button>
</section>
<section class="panel"><div class="heading"><span>调试会话</span><div class="heading-actions"><button id="run" class="icon-button" data-action="run" title="启动所选配置" aria-label="启动所选配置"><svg><use href="#play"/></svg></button></div></div><div id="sessions"></div></section>
<section class="panel"><div class="heading"><span>游戏目标</span><button class="icon-button" data-action="configureLaunch" title="配置 VS Code 启动项" aria-label="配置启动项"><svg><use href="#gear"/></svg></button></div><div id="targets"></div></section>
<section class="panel"><div class="heading"><span>开发工具</span></div><div class="tools"><button class="tool" data-action="build"><svg><use href="#build"/></svg><span>构建</span></button><button class="tool" data-action="check"><svg><use href="#check"/></svg><span>检查项目</span></button><button class="tool" data-action="watch"><svg><use href="#watch"/></svg><span>热编译</span></button><button class="tool" data-action="benchmark"><svg><use href="#chart"/></svg><span>引擎基准</span></button><button class="tool" data-action="hud-preview"><svg><use href="#game"/></svg><span>HUD 预览</span></button><button class="tool" data-action="config"><svg><use href="#gear"/></svg><span>项目配置</span></button></div></section></div>
<script nonce="${nonce}">const vscode=acquireVsCodeApi();let state={},chosen='';const $=x=>document.getElementById(x),esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));function send(type,value,target){vscode.postMessage({type,value,target})}document.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(!b||b.disabled)return;const a=b.dataset.action;if(a==='choose'){chosen=b.dataset.value;render();return}if(a==='run'){send(a,chosen);return}const c=(state.configs||[]).find(x=>x.name===chosen);send(a,b.dataset.value,c?.target)});$('project').addEventListener('change',e=>send('select',e.target.value));$('agent').addEventListener('change',e=>send('agent',e.target.value));
function renderAgent(design){
  $('design').hidden=!design;
  if(!design)return;
  const labels={codex:'Codex CLI',claude:'Claude Code'};
  const active=design.available[0];
  $('agent').replaceChildren(...['auto','codex','claude'].map(id=>{
    const label=id==='auto'?'自动选择 · '+(labels[active]||'未检测到 Agent'):labels[id]+(design.available.includes(id)?'':' · 未检测到');
    return new Option(label,id,false,id===design.selected);
  }));
}
function render(){const p=(state.projects||[]).find(x=>x.uri===state.selected);$('empty').hidden=!!p;$('workspace').hidden=!p;if(!p)return;renderAgent(p.design);const projects=state.projects;$('project').hidden=projects.length<2;$('project').innerHTML=projects.map(x=>'<option value="'+esc(x.uri)+'" '+(x.uri===state.selected?'selected':'')+'>'+esc(x.name)+'</option>').join('');$('error').hidden=!p.error&&p.installed;$('error').textContent=p.error?'项目配置错误':p.installed?'':'请先在项目中运行 npm install';const configs=state.configs||[];if(!configs.some(x=>x.name===chosen))chosen=configs[0]?.name||'';$('run').disabled=!chosen||!p.installed;const sessions=state.sessions||[];$('sessions').innerHTML=sessions.length?sessions.map(s=>'<div class="session"><svg><use href="#play"/></svg><span title="'+esc(s.name)+'">'+esc(s.name)+'</span><button class="icon-button" data-action="stop" data-value="'+esc(s.id)+'" title="停止调试" aria-label="停止调试"><svg><use href="#stop"/></svg></button></div>').join(''):'<div class="muted">没有调试会话</div>';const names={fabric:'Fabric',neoforge:'NeoForge',forge:'Forge',levilamina:'LeviLamina',bedrock:'基岩版',netease:'网易版'};let rows=configs.map(c=>'<button class="row '+(c.name===chosen?'selected':'')+'" data-action="choose" data-value="'+esc(c.name)+'" title="'+esc(c.name)+'"><svg><use href="#'+(c.target==='bedrock'?'bed':'game')+'"/></svg><span class="label">'+esc(configs.filter(x=>x.target===c.target).length>1?c.name:(names[c.target]||c.name))+'</span></button>').join('');if(!configs.some(c=>c.target==='netease'))rows+='<div class="row" aria-disabled="true"><svg><use href="#game"/></svg><span class="label">网易版</span><span class="detail">调试未接入</span></div>';if(!configs.length)rows='<div class="muted">没有启动配置</div>'+rows;$('targets').innerHTML=rows;document.querySelectorAll('.tool').forEach(b=>b.disabled=!p.installed)}window.addEventListener('message',e=>{if(e.data.type==='state'){state=e.data;render()}});send('ready');</script></body></html>`;
}
