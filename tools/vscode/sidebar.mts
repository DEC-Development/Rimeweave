import * as vscode from "vscode";
import { dirname, join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";

type Project = {
  uri: string;
  name: string;
  id: string;
  mode: string;
  targets: string[];
  installed: boolean;
  error?: string;
};

export class Sidebar implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private selected = "";
  private child?: ChildProcess;
  private busy = false;
  private lastProfile?: { project: string; result?: unknown; error?: string };
  private subscriptions: vscode.Disposable[] = [];
  private sessions = new Map<string, vscode.DebugSession>();
  constructor(context: vscode.ExtensionContext) {
    const watcher = vscode.workspace.createFileSystemWatcher("**/rimeweave.json");
    this.subscriptions.push(
      watcher,
      watcher.onDidChange(() => void this.refresh()),
      watcher.onDidCreate(() => void this.refresh()),
      watcher.onDidDelete(() => void this.refresh()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => void this.refresh()),
      vscode.debug.onDidStartDebugSession((session) => {
        this.sessions.set(session.id, session);
        void this.refresh();
      }),
      vscode.debug.onDidTerminateDebugSession((session) => {
        this.sessions.delete(session.id);
        void this.refresh();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("launch")) void this.refresh();
      }),
    );
    context.subscriptions.push({ dispose: () => this.dispose() });
  }
  dispose() {
    this.child?.kill();
    this.subscriptions.forEach((s) => s.dispose());
  }
  private cli(uri: vscode.Uri) {
    const cwd = dirname(uri.fsPath);
    const local = join(cwd, "node_modules", "@dec-development", "rimeweave", "lib", "cli.mts");
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    const example = join(cwd, "..", "lib", "cli.mts");
    return existsSync(local)
      ? local
      : folder && join(folder.uri.fsPath, "example") === cwd && existsSync(example)
        ? example
        : undefined;
  }
  private async projects(): Promise<Project[]> {
    const files = await vscode.workspace.findFiles(
      "**/rimeweave.json",
      "**/{node_modules,dist,.rimeweave}/**",
    );
    return files.map((uri) => {
      try {
        const c = JSON.parse(readFileSync(uri.fsPath, "utf8").replace(/^\uFEFF/, ""));
        return {
          uri: uri.toString(),
          name: String(c.name ?? c.id ?? "未命名"),
          id: String(c.id ?? ""),
          mode: String(c.mode ?? "rules"),
          targets: Array.isArray(c.targets)
            ? c.targets.filter((x: unknown) => typeof x === "string")
            : [],
          installed: !!this.cli(uri),
        };
      } catch (e) {
        return {
          uri: uri.toString(),
          name: "配置错误",
          id: "",
          mode: "",
          targets: [],
          installed: false,
          error: String(e),
        };
      }
    });
  }
  async refresh() {
    if (!this.view) return;
    const projects = await this.projects();
    if (!projects.some((p) => p.uri === this.selected)) this.selected = projects[0]?.uri ?? "";
    const selected = projects.find((p) => p.uri === this.selected);
    const uri = selected ? vscode.Uri.parse(selected.uri) : undefined;
    const folder = uri ? vscode.workspace.getWorkspaceFolder(uri) : undefined;
    const cwd = uri ? dirname(uri.fsPath) : undefined;
    const active =
      !!cwd &&
      [...this.sessions.values()].some(
        (s) => s.configuration.cwd === cwd || s.workspaceFolder?.uri.fsPath === cwd,
      );
    const configs = folder
      ? (
          vscode.workspace
            .getConfiguration("launch", folder.uri)
            .get<vscode.DebugConfiguration[]>("configurations") ?? []
        )
          .filter((c) => typeof c.name === "string")
          .map((c) => String(c.name))
      : [];
    await this.view.webview.postMessage({
      type: "state",
      projects,
      selected: this.selected,
      active,
      configs,
      busy: this.busy,
      profile: this.lastProfile?.project === this.selected ? this.lastProfile : undefined,
    });
  }
  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = markup(randomBytes(16).toString("hex"));
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined;
    });
    view.webview.onDidReceiveMessage(async (msg: { type: string; value?: string }) => {
      if (msg.type === "ready" || msg.type === "refresh") return this.refresh();
      if (msg.type === "select") {
        this.selected = msg.value ?? "";
        return this.refresh();
      }
      if (msg.type === "create") return vscode.commands.executeCommand("rimeweave.create");
      if (!vscode.workspace.isTrusted) return;
      const project = (await this.projects()).find((p) => p.uri === this.selected);
      if (!project) return;
      const uri = vscode.Uri.parse(project.uri),
        cwd = dirname(uri.fsPath);
      if (msg.type === "run") {
        return vscode.commands.executeCommand("rimeweave.debug", uri, undefined, msg.value);
      }
      if (msg.type === "stop") {
        const session = [...this.sessions.values()].find(
          (s) => s.configuration.cwd === cwd || s.workspaceFolder?.uri.fsPath === cwd,
        );
        if (session) return vscode.debug.stopDebugging(session);
        return;
      }
      if (msg.type === "profile") return this.profile(uri, project);
      if (["preview", "check", "watch", "build", "config", "benchmark"].includes(msg.type))
        return vscode.commands.executeCommand("rimeweave." + msg.type, uri, msg.value);
    });
  }
  private async profile(uri: vscode.Uri, project: Project) {
    if (this.busy) return;
    const cli = this.cli(uri);
    if (!cli || project.mode !== "runtime") return;
    this.busy = true;
    this.lastProfile = undefined;
    await this.refresh();
    const child = spawn("node", [cli, "profile", "10000"], { cwd: dirname(uri.fsPath) });
    this.child = child;
    let stdout = "",
      stderr = "",
      finished = false;
    child.stdout?.on("data", (d) => (stdout += d.toString()));
    child.stderr?.on("data", (d) => (stderr += d.toString()));
    const finish = async (error?: string) => {
      if (finished) return;
      finished = true;
      this.busy = false;
      this.child = undefined;
      try {
        const start = stdout.lastIndexOf("\n{");
        this.lastProfile = {
          project: project.uri,
          result: error ? undefined : JSON.parse(start < 0 ? stdout : stdout.slice(start + 1)),
          error,
        };
      } catch {
        this.lastProfile = { project: project.uri, error: "无法解析采样结果" };
      }
      await this.refresh();
    };
    child.on("error", (e) => void finish(e.message));
    child.on("close", (code) => void finish(code === 0 ? undefined : stderr || "分析进程退出"));
  }
}

function markup(nonce: string) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';"><style nonce="${nonce}">
body.vscode-light{color-scheme:light}body.vscode-dark,body.vscode-high-contrast{color-scheme:dark}*{box-sizing:border-box}body{margin:0;color:var(--vscode-foreground);background:var(--vscode-sideBar-background);font:12px/1.5 var(--vscode-font-family)}button,select{font:inherit;color:inherit}button{cursor:pointer}button:focus-visible,select:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}.wrap{padding:12px 12px 24px;min-width:0}.mast{display:flex;align-items:center;gap:9px;margin-bottom:15px}.snow{display:grid;place-items:center;width:31px;height:31px;color:#8ed4ff;background:#183650;border:1px solid #305777;border-radius:8px;font-size:17px}.brand{font-size:14px;font-weight:650;line-height:1.2}.caption{font-size:11px;color:var(--vscode-descriptionForeground);margin-top:2px}.section{padding:13px 0;border-top:1px solid var(--vscode-panel-border)}.header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px;font-weight:650}.label{font-size:11px;color:var(--vscode-descriptionForeground);margin:10px 0 5px}.select{width:100%;border:1px solid var(--vscode-dropdown-border);background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);padding:7px 8px;border-radius:5px}.project{margin-top:8px;padding:11px;border:1px solid var(--vscode-panel-border);border-radius:7px;background:var(--vscode-editor-background)}.project b{font-size:13px;overflow-wrap:anywhere}.row{display:flex;align-items:center;justify-content:space-between;gap:8px}.sub{font-size:11px;color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}.pill{font-size:10px;white-space:nowrap;border-radius:99px;padding:2px 7px;background:#183e36;color:#a5edcf}.pill.warn{background:#493422;color:#f5d5a4}.primary,.secondary,.link{border-radius:5px;padding:7px 9px}.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:0;width:100%;margin-top:10px;font-weight:600}.primary:hover{background:var(--vscode-button-hoverBackground)}.secondary{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);border:0}.secondary:hover{background:var(--vscode-button-secondaryHoverBackground)}.secondary:disabled,.primary:disabled{opacity:.45;cursor:default}.actions{display:grid;grid-template-columns:1fr 1fr;gap:6px}.actions button{min-width:0}.link{border:0;background:transparent;color:var(--vscode-textLink-foreground);padding:0;font-size:11px}.link:hover{text-decoration:underline}.status{display:flex;align-items:center;gap:7px;font-size:11px;color:var(--vscode-descriptionForeground);margin-top:8px}.dot{width:7px;height:7px;flex:none;border-radius:50%;background:#6e7e8d}.dot.running{background:#70dbac}.target-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}.target{border:1px solid var(--vscode-panel-border);border-radius:6px;padding:8px;min-width:0}.target b{display:block;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.target small{display:block;color:var(--vscode-descriptionForeground);font-size:10px;margin:2px 0 6px}.target button{width:100%;padding:5px}.metrics{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:9px}.metric{padding:8px;border-radius:6px;background:var(--vscode-editor-background);border:1px solid var(--vscode-panel-border)}.metric b{display:block;font-size:14px}.metric small{color:var(--vscode-descriptionForeground);font-size:10px}.chart{margin-top:8px;border:1px solid var(--vscode-panel-border);border-radius:6px;padding:7px}.chart svg{display:block;width:100%;height:56px}.empty{font-size:11px;color:var(--vscode-descriptionForeground);padding:8px 0}.error{color:var(--vscode-errorForeground);overflow-wrap:anywhere;white-space:pre-wrap}.foot{color:var(--vscode-descriptionForeground);font-size:10px;margin-top:14px} @media(max-width:190px){.target-grid,.actions{grid-template-columns:1fr}}
</style></head><body><main class="wrap"><header class="mast"><div class="snow">✳</div><div><div class="brand">Rimeweave</div><div class="caption">开发与调试</div></div></header><div id="noProject" hidden><p class="sub">当前工作区没有 Rimeweave 项目。</p><button class="primary" data-action="create">创建项目</button></div><div id="workspace" hidden><section class="section"><div class="header"><span>项目</span><button class="link" data-action="refresh">刷新</button></div><select id="project" class="select" aria-label="选择项目"></select><div class="project"><div class="row"><b id="name"></b><span id="sdk" class="pill"></span></div><div class="sub" id="id"></div></div></section><section class="section"><div class="header"><span>运行与调试</span><button class="link" data-action="config">项目配置</button></div><div class="label">启动配置</div><select id="config" class="select" aria-label="启动配置"></select><button id="run" class="primary" data-action="run">▶  开始调试</button><div class="status"><i id="dot" class="dot"></i><span id="status">尚未运行</span></div><button id="stop" class="secondary" data-action="stop" hidden>停止调试</button></section><section class="section"><div class="header"><span>构建目标</span></div><div id="targets" class="target-grid"></div></section><section class="section"><div class="header"><span>性能分析</span><button id="profile" class="link" data-action="profile">开始采样</button></div><div class="sub">Node 模拟 · 10,000 tick · 1 个模拟玩家</div><div id="profileResult" class="empty">暂无采样数据</div><div class="foot">模拟耗时不包含游戏进程与网络。</div></section><section class="section"><div class="header"><span>更多工具</span></div><div class="actions"><button class="secondary" data-action="preview">模拟运行</button><button class="secondary" data-action="watch">热编译</button><button class="secondary" data-action="check">检查项目</button><button class="secondary" data-action="benchmark">QuickJS 基准</button></div></section></div></main><script nonce="${nonce}">
const vscode=acquireVsCodeApi();let state={};const $=x=>document.getElementById(x);const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));function send(type,value){vscode.postMessage({type,value})}document.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(b&&!b.disabled)send(b.dataset.action,b.dataset.action==='run'?$('config').value:b.dataset.value)});$('project').addEventListener('change',e=>send('select',e.target.value));window.addEventListener('message',e=>{if(e.data.type!=='state')return;state=e.data;const p=state.projects.find(x=>x.uri===state.selected);$('noProject').hidden=!!p;$('workspace').hidden=!p;$('project').innerHTML=state.projects.map(x=>'<option value="'+escapeHtml(x.uri)+'" '+(x.uri===state.selected?'selected':'')+'>'+escapeHtml(x.name)+'</option>').join('');if(!p)return;$('name').textContent=p.name;$('id').textContent=p.id+' · '+(p.mode==='runtime'?'运行时':'规则模式');$('sdk').textContent=p.error?'配置错误':p.installed?'SDK 已连接':'未安装 SDK';$('sdk').className='pill'+(p.installed&&!p.error?'':' warn');let configs=state.configs||[];const previous=$('config').value;$('config').innerHTML=configs.length?configs.map(c=>'<option '+(c===previous?'selected':'')+'>'+escapeHtml(c)+'</option>').join(''):'<option value="">Rimeweave：模拟调试</option>';$('run').disabled=!p.installed||state.active;$('status').textContent=state.active?'调试进行中':'尚未运行';$('dot').className='dot'+(state.active?' running':'');$('stop').hidden=!state.active;const names={fabric:'Fabric',neoforge:'NeoForge',bedrock:'Bedrock',netease:'网易 ModSDK'};$('targets').innerHTML=Object.keys(names).map(t=>{let unavailable=t==='netease'&&p.mode==='runtime';return '<div class="target"><b>'+names[t]+'</b><small>'+(unavailable?'运行时未接入':p.targets.includes(t)?'已配置':'未配置')+'</small><button class="secondary" data-action="build" data-value="'+t+'" '+(!p.installed||unavailable?'disabled':'')+'>构建</button></div>'}).join('');$('profile').disabled=state.busy||!p.installed||p.mode!=='runtime';$('profile').textContent=state.busy?'采样中…':'开始采样';const out=$('profileResult');const data=state.profile;if(!data){out.className='empty';out.textContent='暂无采样数据';return}if(data.error){out.className='error';out.textContent=data.error;return}const r=data.result;out.className='';const n=v=>Number(v).toFixed(3);let samples=(r.callbackSamples||[]).filter(x=>Number.isFinite(x.durationMs)&&x.durationMs>=0);let peak=Math.max(...samples.map(x=>x.durationMs),.000001);let path=samples.map((s,i)=>(i?'L':'M')+(samples.length===1?0:i/(samples.length-1)*100).toFixed(2)+' '+(52-s.durationMs/peak*48).toFixed(2)).join(' ');out.innerHTML='<div class="metrics"><div class="metric"><b>'+n(r.meanCallbackMs)+' ms</b><small>平均回调</small></div><div class="metric"><b>'+n(r.p95CallbackMs)+' ms</b><small>P95 回调</small></div></div>'+(samples.length?'<div class="chart"><svg viewBox="0 0 100 56" preserveAspectRatio="none" role="img" aria-label="回调耗时曲线"><path d="'+path+'" fill="none" stroke="#78caff" stroke-width="1" vector-effect="non-scaling-stroke"/></svg><span class="sub">'+r.callbacks+' 次回调 · 峰值 '+n(peak)+' ms</span></div>':'<div class="empty">没有回调采样</div>')});send('ready');</script></body></html>`;
}
