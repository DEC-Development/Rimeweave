import { createServer, type Server } from "node:http";
import { readFileSync, readdirSync, realpathSync, existsSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import ts from "typescript";
import { watch } from "chokidar";
import { discoverDeclarations } from "../../compiler/declarations.mts";
import { previewFunctions, uiModule } from "../../project/preview-syntax.mts";
import { compileScreens, screenTextures } from "../../compiler/ui/screen.mts";
import { validateHuds } from "../../compiler/ui/validate.mts";
import { config } from "../../project/config.mts";
import { Composition } from "../../../sdk/ui/composition.mts";
import { animationFrame, type HudDefinition, type HudPointerEvent, type HudState } from "../../../sdk/ui/index.mts";
import {
  applyHudPointer,
  layoutHud,
  mergeHudState,
  resolveHud,
  hudGeometrySignature,
  assertHudGeometry,
  type HudFrame,
} from "../../../sdk/ui/layout.mts";
import { encodeHud } from "../../../sdk/ui/title-packet.mts";
import { compileContainerPreviews, type ContainerPreview } from "./container-preview.mts";

export async function compileHudPreviews(root: string, inputs?: Set<string>): Promise<HudDefinition[]> {
  const c = config(root),
    result = new Map<string, HudDefinition>();
  const files: string[] = [];
  function visit(dir: string) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, item.name);
      if (item.isDirectory()) visit(path);
      else if (item.isFile() && /\.(?:m?ts)$/.test(item.name)) files.push(path);
    }
  }
  visit(join(root, "src"));
  for (const path of files) {
    const source = ts.createSourceFile(
      path,
      readFileSync(path, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const ids: string[] = [];
    const direct = new Set<string>(),
      hudImports = new Set<string>(),
      screenImports = new Set<string>(),
      namespaces = new Set<string>();
    for (const statement of source.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        statement.moduleSpecifier.text !== uiModule
      )
        continue;
      const bindings = statement.importClause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
      if (bindings && ts.isNamedImports(bindings))
        for (const item of bindings.elements) {
          const name = (item.propertyName ?? item.name).text;
          if (name === "Preview") direct.add(item.name.text);
          if (name === "defineScreen" || name === "definePlayerHud") screenImports.add(item.name.text);
          if (name === "defineHud") hudImports.add(item.name.text);
        }
    }
    const rendered = new Map<string, string[]>();
    function collect(node: ts.Node) {
      if (
        ts.isCallExpression(node) &&
        node.arguments.length &&
        ts.isObjectLiteralExpression(node.arguments[0])
      ) {
        const callee = node.expression;
        const screenCall = ts.isIdentifier(callee) ? screenImports.has(callee.text)
          : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) &&
            namespaces.has(callee.expression.text) && ["defineScreen","definePlayerHud"].includes(callee.name.text);
        if (screenCall) {
          const id = node.arguments[0].properties.find(p => ts.isPropertyAssignment(p) && p.name.getText(source) === "id");
          if (id && ts.isPropertyAssignment(id) && ts.isStringLiteral(id.initializer)) ids.push(id.initializer.text);
        }
        if (
          (ts.isIdentifier(callee) && hudImports.has(callee.text)) ||
          (ts.isPropertyAccessExpression(callee) &&
            ts.isIdentifier(callee.expression) &&
            namespaces.has(callee.expression.text) &&
            callee.name.text === "defineHud")
        ) {
          const properties = node.arguments[0].properties;
          const id = properties.find(
            (p) => ts.isPropertyAssignment(p) && p.name.getText(source) === "id",
          );
          const render = properties.find((p) => p.name?.getText(source) === "render");
          const name =
            render &&
            (ts.isShorthandPropertyAssignment(render)
              ? render.name
              : ts.isPropertyAssignment(render) && ts.isIdentifier(render.initializer)
                ? render.initializer
                : undefined);
          if (id && ts.isPropertyAssignment(id) && ts.isStringLiteral(id.initializer) && name) {
            const list = rendered.get(name.text) ?? [];
            list.push(id.initializer.text);
            rendered.set(name.text, list);
          }
        }
      }
      ts.forEachChild(node, collect);
    }
    collect(source);
    const isPreview = (expr: ts.Expression) =>
      (ts.isIdentifier(expr) && direct.has(expr.text)) ||
      (ts.isPropertyAccessExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        namespaces.has(expr.expression.text) &&
        expr.name.text === "Preview");
    const components = new Map<string, ts.FunctionDeclaration | ts.Expression>();
    const functions = new Map<string, ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression>();
    for (const { node } of previewFunctions(ts, source))
      components.set(node.name!.text, node);
    for (const statement of source.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name && statement.body)
        functions.set(statement.name.text, statement);
      if (!ts.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        const call = declaration.initializer;
        if (!ts.isIdentifier(declaration.name) || !call) continue;
        if (ts.isArrowFunction(call) || ts.isFunctionExpression(call))
          functions.set(declaration.name.text, call);
        if (ts.isCallExpression(call) && isPreview(call.expression) && call.arguments.length === 1)
          components.set(declaration.name.text, call.arguments[0]);
      }
    }
    const standalone: string[] = [];
    for (const [name, component] of components) {
      const linked = rendered.get(name);
      if (linked?.length) {
        ids.push(...linked);
        continue;
      }
      const callable = ts.isIdentifier(component) ? functions.get(component.text) : component;
      const parameters = callable && (ts.isFunctionDeclaration(callable) || ts.isArrowFunction(callable) || ts.isFunctionExpression(callable))
        ? callable.parameters
        : undefined;
      const initializer = parameters?.[0]?.initializer;
      if (!parameters || parameters.length > 1 || (parameters.length === 1 && !initializer))
        throw Error(
          `Preview ${name} needs a defineHud render reference or a default state parameter: ${path}`,
        );
      const id = name
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "_")
        .slice(0, 32);
      if (!/^[a-z]/.test(id)) throw Error("Invalid Preview function name: " + name);
      ids.push(id);
      standalone.push(
        `__rw_define_preview({id:${JSON.stringify(id)},anchor:"center",state:${initializer?.getText(source) ?? "{}"},render:${name}});`,
      );
    }
    for (const statement of source.statements) {
      if (!ts.isClassDeclaration(statement)) continue;
      const annotated = ts.getDecorators(statement)?.some((decorator) => {
        return isPreview(decorator.expression);
      });
      if (!annotated) continue;
      const member = statement.members.find(
        (member) =>
          ts.isPropertyDeclaration(member) &&
          member.name.getText(source) === "hud" &&
          member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword),
      );
      if (!member || !ts.isPropertyDeclaration(member))
        throw Error("@Preview class needs static hud: " + path);
      const call = member.initializer;
      if (
        !call ||
        !ts.isCallExpression(call) ||
        !call.arguments[0] ||
        !ts.isObjectLiteralExpression(call.arguments[0])
      )
        throw Error("@Preview static hud must call defineHud: " + path);
      const id = call.arguments[0].properties.find(
        (p) => ts.isPropertyAssignment(p) && p.name.getText(source) === "id",
      );
      if (!id || !ts.isPropertyAssignment(id) || !ts.isStringLiteral(id.initializer))
        throw Error("@Preview needs a literal HUD id: " + path);
      ids.push(id.initializer.text);
    }
    if (!ids.length) continue;
    const previewSource = standalone.length
      ? source.text +
        `\nimport {defineHud as __rw_define_preview} from ${JSON.stringify(uiModule)};\n` +
        standalone.join("\n")
      : undefined;
    const declared = await discoverDeclarations({ ...c, entry: path }, previewSource, inputs);
    for (const id of ids) {
      const hud = declared.huds.find((h) => h.id === id);
      if (!hud) throw Error("@Preview does not resolve to a HUD: " + id);
      if (result.has(id)) throw Error("Duplicate HUD preview: " + id);
      result.set(id, hud);
    }
  }
  return validateHuds(c, [...result.values()]);
}

export async function startHudPreview(
  root: string,
  port = 0,
  vanillaAssets?: string,
): Promise<{ server: Server; url: string; close(): Promise<void> }> {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("Invalid preview port");
  const vanillaRoot = vanillaAssets && realpathSync(vanillaAssets);
  const vanillaFiles = new Set(["textures/ui/dialog_background_opaque.png", "textures/ui/cell_image.png", "textures/ui/close_button_default.png", "font/default8.png"]);
  if (vanillaRoot) for (const file of vanillaFiles) {
    if (!existsSync(join(vanillaRoot, file))) throw Error("Missing vanilla preview asset: " + file);
  }
  let generated=new Map<string,Uint8Array>();
  let previews: HudDefinition[] = [],
    containers: ContainerPreview[] = [],
    error = "",
    revision = 0,
    busy = false,
    pending = false;
  // Keep independent clocks and remembered component state for each preview tab.
  const sessions = new Map<string,{id:string; composition:Composition; tick:number}>();
  let shared = new Set<string>();
  let watcher: ReturnType<typeof watch> | undefined;
  async function compile() {
    if (busy) {
      pending = true;
      return;
    }
    busy = true;
    do {
      pending = false;
      try {
        const inputs = new Set<string>();
        const [nextHuds, nextContainers] = await Promise.all([
          compileHudPreviews(root, inputs),
          compileContainerPreviews(config(root), !!vanillaRoot, inputs),
        ]);
        generated=screenTextures(compileScreens(nextHuds));
        // Imported components may live outside this example's src directory.
        const next = new Set([...inputs].filter(path => {
          const rel = relative(join(root, "src"), path);
          return rel.startsWith("..") || isAbsolute(rel);
        }));
        for (const path of next) if (!shared.has(path)) watcher?.add(path);
        for (const path of shared) if (!next.has(path)) watcher?.unwatch(path);
        shared = next;
        previews = nextHuds;
        containers = nextContainers;
        error = "";
      } catch (e) {
        error = String(e);
      }
      sessions.clear();
      revision++;
    } while (pending);
    busy = false;
  }
  await compile();
  watcher = watch([...shared, join(root, "src"), join(root, "assets"), join(root, "rimeweave.json")], {
    ignoreInitial: true,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  watcher.on("all", () => {
    clearTimeout(timer);
    timer = setTimeout(() => void compile(), 80);
  });
  await new Promise<void>((ok, fail) => {
    watcher.once("ready", ok);
    watcher.once("error", fail);
  });
  const server = createServer(async (req, res) => {
    const json = (value: unknown, status = 200) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(html);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/previews") {
        json({
          revision,
          error,
          previews: [
            ...previews.map((h) => ({ id: h.id, state: h.state, interactive: !!h.onPointer })),
            ...containers.map(({ id, state }) => ({ id, state })),
          ],
        });
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/frame") {
        let data = "";
        for await (const chunk of req) {
          data += chunk;
          if (data.length > 65536) throw Error("Request too large");
        }
        const { id, state, events = [], session, tick=0 } = JSON.parse(data) as {
          id: string; state: HudState; events?: HudPointerEvent[]; session?:string; tick?:number;
        };
        if (!Array.isArray(events) || events.length > 32) throw Error("Invalid pointer batch");
        let clock;
        if(session!==undefined){
          if(typeof session!=="string"||session.length>80||!Number.isSafeInteger(tick)||tick<0)throw Error("Invalid preview clock");
          clock=sessions.get(session);
          if(!clock||clock.id!==id||clock.tick>tick){
            if(sessions.size>=32)sessions.delete(sessions.keys().next().value!);
            clock={id,composition:new Composition(),tick};
            sessions.set(session,clock);
          }
          clock.tick=tick;
        }
        const container = containers.find((value) => value.id === id);
        if (container) {
          const animatedDraw = container.render(state ?? {}, clock?.composition, tick);
          json(previewMotion({ ...container.frame, animatedDraw, running: clock?.composition.running }));
          return;
        }
        const hud = previews.find((h) => h.id === id);
        if (!hud) throw Error("Preview not found");
        let merged = mergeHudState(hud, hud.state, state);
        for (const event of events) merged = applyHudPointer(hud, merged, event);
        const layout = layoutHud(hud, merged, undefined, clock?.composition, tick);
        if (hud.render) assertHudGeometry(layout, hudGeometrySignature(layoutHud(hud)));
        const c = config(root);
        if (!hud.screen && c.targets.some((t) => t === "bedrock" || t === "netease"))
          encodeHud(c.id, layout, merged);
        const frame = previewMotion(resolveHud(layout, merged));
        json({...frame,...(events.length?{state:merged}:{}),...(clock?.composition.running?{running:true}:{})});
        return;
      }
      if (req.method === "GET" && url.pathname === "/asset") {
        const name = url.searchParams.get("path") ?? "";
        if (!/^textures\/[a-z0-9_./-]+\.png$/.test(name) || name.split("/").includes(".."))
          throw Error("Invalid asset");
        const texture=generated.get(name);
        if(texture){
          res.writeHead(200,{"Content-Type":"image/png","Cache-Control":"no-store"});
          res.end(texture);
          return;
        }
        const assets = realpathSync(join(root, "assets")),
          file = realpathSync(resolve(assets, name)),
          rel = relative(assets, file);
        if (rel.startsWith("..") || isAbsolute(rel)) throw Error("Asset outside project");
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
        res.end(readFileSync(file));
        return;
      }
      if (req.method === "GET" && url.pathname === "/vanilla-asset") {
        const name = url.searchParams.get("path") ?? "";
        if (!vanillaRoot || !vanillaFiles.has(name)) throw Error("Invalid vanilla preview asset");
        const file = realpathSync(join(vanillaRoot, name));
        const rel = relative(vanillaRoot, file);
        if (rel.startsWith("..") || isAbsolute(rel)) throw Error("Asset outside vanilla pack");
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
        res.end(readFileSync(file));
        return;
      }
      json({ error: "Not found" }, 404);
    } catch (e) {
      json({ error: String(e) }, 400);
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Preview server failed");
  return {
    server,
    url: "http://127.0.0.1:" + address.port,
    async close() {
      clearTimeout(timer);
      await watcher?.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function previewMotion<T extends HudFrame & { animatedDraw?: HudFrame["draw"] }>(frame: T) {
  for (const node of [...frame.draw, ...(frame.animatedDraw ?? [])]) {
    if (node.animation) Object.assign(node,{motion:samplesFor(node.animation)});
  }
  const animation = frame.animation;
  if (!animation) return frame;
  // Sample the shared animation curve, including the end pose before looping.
  return { ...frame, motion: samplesFor(animation) };
}
function samplesFor(animation:NonNullable<HudFrame['animation']>) {
  return Array.from({ length: 33 }, (_, i) =>
    animationFrame({ ...animation, repeat: "once" }, (animation.duration * i) / 32),
  );
}

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rimeweave UI Preview</title>
<style>
:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#11171d;color:#e2e9ef}*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;display:grid;grid-template-rows:54px minmax(0,1fr)}header{display:flex;align-items:center;gap:12px;padding:0 20px;border-bottom:1px solid #303b45}header strong{font-size:14px;letter-spacing:.02em}select,input,textarea{font:inherit;color:inherit;background:#232d36;border:1px solid #435260;border-radius:5px;padding:6px}aside{overflow:auto;padding:20px;border-left:1px solid #303b45;background:#161f27;min-width:220px}main{display:grid;grid-template-columns:minmax(0,1fr) 250px;min-height:0}section{min-height:0;padding:22px;display:flex;align-items:center;justify-content:center;min-width:0;position:relative}#screen{width:min(100%,calc((100vh - 98px) * 1.77778));aspect-ratio:16/9;position:relative;overflow:hidden;border:1px solid #415464;background:linear-gradient(#293c4b 0 50%,#202d35 50%);box-shadow:0 15px 50px #0006}#screen::before{content:"";position:absolute;inset:0;background-image:linear-gradient(#ffffff08 1px,transparent 1px),linear-gradient(90deg,#ffffff08 1px,transparent 1px);background-size:24px 24px}#canvas{position:absolute;transform-origin:top left;width:480px;height:270px;overflow:hidden;image-rendering:pixelated}#crosshair{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);color:#ffffff8c;font:20px monospace}#nodes,.preview-layer{position:absolute;inset:0;pointer-events:none}.element{position:absolute;overflow:hidden;white-space:pre;font:9px monospace;display:flex;align-items:center}h2{font-size:14px;margin:0 0 18px}label{display:flex;flex-direction:column;gap:6px;font-size:12px;color:#aabac7;margin-bottom:14px}label input[type=checkbox]{align-self:start}.status{margin-left:auto;font:12px monospace;color:#8cd5bd}#error{position:absolute;top:15px;left:20px;right:20px;color:#f3a9a9;font-size:12px;white-space:pre-wrap;z-index:20}button{background:#243641;border:1px solid #4a6977;color:#d9edf5;padding:6px 11px;border-radius:5px;cursor:pointer}small{color:#8ea4b3} @media(max-width:680px){body{height:auto;overflow:auto}main{grid-template-columns:1fr;grid-template-rows:auto 1fr}aside{border-left:0;border-top:1px solid #303b45}section{padding:12px}}
</style></head><body><header><strong>Rimeweave / UI Preview</strong><select id="views" aria-label="UI preview"></select><span class="status" id="status">Compiling</span></header><main><section><div id="error"></div><div id="screen"><div id="canvas"><div id="crosshair">+</div><div id="nodes"></div></div></div></section><aside><h2>State</h2><div id="fields"></div><button id="reset">Reset state</button> <button id="replay">Replay</button><p><small>480 × 270 · live compile</small></p></aside></main>
<script>
const select=document.querySelector('#views'),fields=document.querySelector('#fields'),nodes=document.querySelector('#nodes'),err=document.querySelector('#error'),status=document.querySelector('#status');let list=[],patch={},revision=-1,serial=0,motionKey="",motionLayer;
new ResizeObserver(()=>{const screen=document.querySelector('#screen');document.querySelector('#canvas').style.transform='scale('+screen.clientWidth/480+')'}).observe(document.querySelector('#screen'));
function inputs(){fields.replaceChildren();const current=list.find(h=>h.id===select.value);if(!current)return;for(const [key,initial] of Object.entries(current.state)){const label=document.createElement('label');label.textContent=key;const complex=typeof initial==='object';const input=document.createElement(complex?'textarea':'input');if(!complex)input.type=typeof initial==='boolean'?'checkbox':typeof initial==='number'?'number':'text';if(complex)input.value=JSON.stringify(patch[key]??initial,null,2);else if(input.type==='checkbox')input.checked=patch[key]??initial;else input.value=patch[key]??initial;input.addEventListener('input',()=>{try{patch[key]=complex?JSON.parse(input.value):input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value;err.textContent='';draw()}catch(e){err.textContent=String(e)}});label.append(input);fields.append(label)}}
let vanillaFont;
function bitmapLabel(el, n) {
  if (!vanillaFont) {
    const image = new Image();
    image.src = '/vanilla-asset?path=font/default8.png';
    vanillaFont = image.decode().then(() => {
      const atlas = document.createElement('canvas'); atlas.width = atlas.height = 128;
      const ctx = atlas.getContext('2d'); ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, 128, 128).data;
      const widths = Array.from({length:256}, (_, code) => {
        if (code === 32) return 4;
        let right = 0;
        for (let y=0;y<8;y++) for(let x=0;x<8;x++)
          if (pixels[(((code>>4)*8+y)*128+(code%16)*8+x)*4+3]) right=Math.max(right,x+1);
        return Math.min(8,right+1);
      });
      return {image,widths};
    });
  }
  if ([...n.text].some(c=>c.codePointAt(0)>255)) return;
  vanillaFont.then(({image,widths}) => {
    const codes = [...n.text].map(c=>c.charCodeAt(0));
    const canvas = document.createElement('canvas');
    canvas.width = codes.reduce((total,code)=>total+widths[code],0); canvas.height=8;
    const ctx=canvas.getContext('2d'); let x=0;
    for(const code of codes){const w=widths[code];ctx.drawImage(image,(code%16)*8,(code>>4)*8,w,8,x,0,w,8);x+=w;}
    ctx.globalCompositeOperation='source-in';ctx.fillStyle=n.color;ctx.fillRect(0,0,canvas.width,8);
    canvas.style.cssText='image-rendering:pixelated;flex:none';el.replaceChildren(canvas);
  }).catch(()=>{});
}
function drawElements(parent, draw, x, y) {
  const running = new Map([...parent.children].map(el=>[el.dataset.track,el.getAnimations()[0]?.currentTime]));
  parent.replaceChildren();
  for (const n of draw) {
    const el = document.createElement('div');
    el.className = 'element';
    Object.assign(el.style, {left:x+n.x+'px', top:y+n.y+'px', width:n.width+'px', height:n.height+'px'});
    if (n.opacity !== undefined) el.style.opacity=String(n.opacity);
    if (n.clip) {
      const cut = (1-n.clip.fraction)*100+'%';
      el.style.clipPath='inset('+({ left:'0 '+cut+' 0 0', right:'0 0 0 '+cut, bottom:cut+' 0 0 0', top:'0 0 '+cut+' 0' })[n.clip.from]+')';
    }
    if (n.kind === 'rect') el.style.background = n.color;
    else if (n.kind === 'image') {
      const url = (n.vanilla?'/vanilla-asset':'/asset')+'?path='+encodeURIComponent(n.texture)+'&rev='+revision;
      if (n.vanilla?.slice) {
        el.style.border=n.vanilla.border+'px solid transparent';
        el.style.borderImage='url("'+url+'") '+n.vanilla.slice+' fill stretch';
        el.style.imageRendering='pixelated';
      } else {
        const img = document.createElement('img');
        img.src = url;
        img.style.cssText = 'width:100%;height:100%;image-rendering:pixelated';
        el.append(img);
      }
    } else {
      el.textContent = n.text;
      el.style.color = n.color;
      el.style.justifyContent = {left:'flex-start', center:'center', right:'flex-end'}[n.align];
      if (n.shadow) el.style.textShadow = '1px 1px #000';
      if (n.vanillaText) bitmapLabel(el,n);
    }
    parent.append(el);
    if(n.motion){
      el.dataset.track=JSON.stringify([n.x,n.y,n.kind,n.animation,n.texture,n.color]);
      const effect=el.animate(n.motion.map(p=>({opacity:p.opacity*(n.opacity??1),transform:'translate('+p.offset[0]+'px,'+p.offset[1]+'px)'})),
        {duration:n.animation.duration*50,iterations:n.animation.repeat==='loop'?Infinity:1,fill:'both'});
      effect.currentTime=running.get(el.dataset.track)??0;
    }
  }
}
function layer() {
  const el = document.createElement('div');
  el.className = 'preview-layer';
  return el;
}
const canvas = document.querySelector('#canvas');
let hitLayer, pointerId, sending = false, queue = [];
function clearPointer() {
  const id = pointerId;
  pointerId = undefined;
  queue = [];
  hitLayer = undefined;
  canvas.style.touchAction = '';
  if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
}
function local(event) {
  const rect = hitLayer.getBoundingClientRect();
  return {x:(event.clientX-rect.left)*hitLayer.clientWidth/rect.width, y:(event.clientY-rect.top)*hitLayer.clientHeight/rect.height};
}
// Serialize batches so a slow frame cannot undo a later press or lose the release.
async function flush() {
  if (sending || !queue.length) return;
  sending = true;
  try {
    while (queue.length) await draw(queue.splice(0,32));
  } finally {sending = false;}
}
function enqueue(event) {
  queue.push(event);
  if (event.type !== 'move') void flush();
  else if (!sending && queue.length === 1) requestAnimationFrame(flush);
}
canvas.onpointerdown = e => {
  if (!hitLayer || pointerId !== undefined || !e.isPrimary || e.button !== 0) return;
  const point = local(e);
  if (point.x<0 || point.y<0 || point.x>=hitLayer.clientWidth || point.y>=hitLayer.clientHeight) return;
  pointerId=e.pointerId;
  canvas.setPointerCapture(pointerId);
  enqueue({type:'down', ...point});
};
canvas.onpointermove = e => {
  if (!hitLayer || (pointerId !== undefined && pointerId !== e.pointerId) || !e.isPrimary) return;
  const point = local(e);
  if (pointerId === undefined && (point.x<0 || point.y<0 || point.x>=hitLayer.clientWidth || point.y>=hitLayer.clientHeight)) return;
  enqueue({type:'move', ...point});
};
canvas.onpointerup = e => {
  if (pointerId !== e.pointerId) return;
  pointerId=undefined;
  enqueue({type:'up', ...local(e)});
};
function cancelDrag() {
  if (pointerId === undefined) return;
  const id = pointerId;
  pointerId = undefined;
  if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  enqueue({type:'cancel'});
}
canvas.onlostpointercapture = canvas.onpointercancel = e => {
  if (pointerId === e.pointerId) cancelDrag();
};
window.addEventListener('blur',cancelDrag);
window.addEventListener('keydown',e=>{if(e.key==='Escape') cancelDrag()});
let session, epoch, nextTick;
async function draw(events=[]) {
  clearTimeout(nextTick);
  if(!motionKey){session=Math.random().toString(36).slice(2);epoch=performance.now();}
  const tick=Math.floor((performance.now()-epoch)/50);
  const token = ++serial;
  if (!select.value) {nodes.replaceChildren();motionKey='';return;}
  try {
    const response = await fetch('/api/frame',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:select.value,state:patch,events,session,tick})});
    const frame = await response.json();
    if (token !== serial) return;
    if (!response.ok) {err.textContent=frame.error;return;}
    if(frame.running)nextTick=setTimeout(()=>draw(),Math.max(1,epoch+(tick+1)*50-performance.now()));
    if (frame.state) {
      patch = frame.state;
      if (!fields.contains(document.activeElement)) inputs();
    }
    const x = (frame.anchor.endsWith('left')?0:frame.anchor.endsWith('right')?480-frame.width:(480-frame.width)/2)+frame.offset[0];
    const y = (frame.anchor.startsWith('top')?0:frame.anchor.startsWith('bottom')?270-frame.height:(270-frame.height)/2)+frame.offset[1];
    const key = frame.id+':'+revision;
    const restart = key !== motionKey;
    if (restart) {
      nodes.replaceChildren();
      motionLayer = layer();
      if (frame.animatedDraw) nodes.append(layer(),motionLayer,layer());
      else nodes.append(motionLayer);
      motionKey = key;
    }
    if (frame.animatedDraw) {
      drawElements(nodes.firstElementChild, frame.draw, x, y);
      drawElements(motionLayer, frame.animatedDraw, x, y);
      drawElements(nodes.lastElementChild, frame.foregroundDraw, x, y);
    } else drawElements(motionLayer, frame.draw, x, y);
    if (restart && list.find(h=>h.id===select.value)?.interactive) {
      hitLayer=document.createElement('div');
      Object.assign(hitLayer.style,{position:'absolute',left:x+'px',top:y+'px',width:frame.width+'px',height:frame.height+'px'});
      nodes.append(hitLayer);
      canvas.style.touchAction='none';
    }
    document.querySelector('#crosshair').hidden = !!frame.animatedDraw || !!hitLayer;
    if (restart && frame.motion) {
      motionLayer.animate(frame.motion.map(point=>({opacity:point.opacity,transform:'translate('+point.offset[0]+'px, '+point.offset[1]+'px)'})), {
        duration:frame.animation.duration*50,
        iterations:frame.animation.repeat==='loop'?Infinity:1,
        fill:'both'
      });
    }
  } catch (e) {err.textContent=String(e);}
}
async function refresh(){try{const data=await(await fetch('/api/previews')).json();if(data.revision===revision)return;if(hitLayer)patch={};clearPointer();revision=data.revision;err.textContent=data.error;status.textContent=data.error?'Compile error':data.previews.length?'Live':'No @Preview';const old=select.value;list=data.previews;select.replaceChildren(...list.map(h=>{const option=document.createElement('option');option.value=option.textContent=h.id;return option}));if(list.some(h=>h.id===old))select.value=old;else patch={};const current=list.find(h=>h.id===select.value);if(current)patch=Object.fromEntries(Object.entries(patch).filter(([key,value])=>Object.hasOwn(current.state,key)&&typeof current.state[key]===typeof value));inputs();draw()}catch(e){status.textContent='Disconnected'}}
select.onchange=()=>{clearPointer();patch={};motionKey='';inputs();draw()};document.querySelector('#replay').onclick=()=>{clearPointer();motionKey='';draw()};document.querySelector('#reset').onclick=()=>{clearPointer();motionKey='';patch={};inputs();draw()};refresh();setInterval(refresh,500);
</script></body></html>`;
