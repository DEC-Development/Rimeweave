import { label, type Entry, type Catalog } from "./catalog.mts";
import { plate } from "./plate.mts";
import { createStage } from "./stage.mts";
const data: Catalog = JSON.parse(document.getElementById("catalog")!.textContent!);
const byId = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const escape = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const paths: Record<string, string> = {
  cube: "M12 2 2 7.5v10L12 23l10-5.5v-10L12 2Zm0 21V13M2 7.5 12 13l10-5.5M7 5l10 5.5",
  list: "M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1",
  close: "M5 5l14 14M5 19 19 5",
  prev: "M15 5l-7 7 7 7",
  orbit: "M2 12c0-6 20-6 20 0 0 5-13 6-18 3m0 0 5-1m-5 1 2 4M12 2v20",
  star: "M12 2l2.3 7.7L22 12l-7.7 2.3L12 22l-2.3-7.7L2 12l7.7-2.3ZM4 2v4M2 4h4",
  arrow: "M4 12h16M14 6l6 6-6 6",
  mouse: "M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0ZM12 6v4",
  camera: "M2 7h5l2-3h6l2 3h5v13H2ZM16 13a4 4 0 1 0-8 0 4 4 0 1 0 8 0",
  aim: "M12 2v5M2 12h5M12 17v5M17 12h5M20 12a8 8 0 1 0-16 0 8 8 0 1 0 16 0",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 1 1 8 0v4M12 15v2",
  search: "M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  game: "M8 6h8q4 0 5 5l1 6q0 4-4 2l-3-3H9l-3 3q-4 2-4-2l1-6q1-5 5-5ZM6 11h4m-2-2v4m7-2h.1m2.9-2h.1",
  play: "M7 4v16l13-8Z",
  pause: "M8 5v14M16 5v14",
  step: "M6 5v14l10-7ZM19 5v14",
  reset: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  spin: "M22 12a10 5 0 1 1-5-4M14 4l3 4-4 2M12 12v8",
  expand: "M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  next: "M9 5l7 7-7 7",
  heart: "M12 21 3 12Q-1 5 6 4q4 0 6 4 2-4 6-4 7 1 3 8Z",
  tag: "M2 3h9l11 11-8 8L3 11Zm5 4h.1",
  save: "M4 4h13l3 3v13H4ZM8 4v6h8V4M8 20v-6h8v6",
};
function icon(name: string) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] ?? paths.cube}"/></svg>`;
}
function btn(id: string, name: string, text: string) {
  return `<button id="${id}" class="icon" aria-label="${text}" title="${text}">${icon(name)}</button>`;
}
const options = (pairs: string[][]) =>
  pairs.map(([v, text]) => `<option value="${escape(v)}">${escape(text)}</option>`).join("");
document.title = data.name + " · Rimeweave Wiki";
document.body.insertAdjacentHTML(
  "beforeend",
  `
<header>
<div class="brand"><svg viewBox="0 0 42 40" class="mark" aria-hidden="true"><path fill="currentColor" d="M1 9l8 3v18l10 5v4L1 31ZM41 9l-8 3v18l-10 5v4l18-8ZM11 7l8 7v18l-8-5Zm20 0-8 7v18l8-5Z"/><path fill="var(--accent)" d="M21 0l1.85 5L28 7l-5.15 1.8L21 14l-1.9-5.2L14 7l5.1-2Z"/></svg>Rimeweave</div>
<div class="project">${escape(data.name)} <small>v${escape(data.version)}</small></div>
<div class="modes"><button id="read" class="active">${icon("book")}图鉴</button><button id="demo">${icon("game")}模拟器</button></div>
<button id="find" aria-label="搜索目录">${icon("search")}<span>搜索条目</span><kbd>/</kbd></button>
</header>
<main>
<div class="shade" id="shade"></div>
<nav aria-label="条目目录"><div class="navhead"><strong>图鉴目录</strong><small>${data.entries.length} 项</small>${btn("close", "close", "关闭目录")}</div>
<label class="search">${icon("search")}<input type="search" placeholder="搜索名称或 ID" id="query" autocomplete="off"><kbd>/</kbd></label>
<select id="filter" aria-label="筛选创造栏">${options([["", "全部分类"], ...Array.from(new Set(data.entries.flatMap((e) => (e.tab ? [e.tab] : []))), (t) => [t, "创造栏 · " + t])])}</select>
<div id="index"></div></nav>
<section class="center">
<div class="view" id="view">${plate()}<div id="canvas"></div>
<div class="folio"><i id="number"></i><span id="caption"></span></div>
<div class="tools">${btn("home", "reset", "重置视角")}${btn("spin", "spin", "自动旋转")}${btn("full", "expand", "展开场景")}</div>
<div id="status">${icon("heart")}<span id="health"></span><span id="actor"></span></div><div id="hint"></div>
<div class="bar">
<div class="line"><div id="chooser"></div>${btn("play", "pause", "播放或暂停")}${btn("step", "step", "单步一刻")}<span id="time"></span><div id="belt" role="group" aria-label="测试快捷栏"></div><input id="progress" type="range" min="0" max="1000" value="0" aria-label="动画时间"><span id="total"></span><select id="speed" aria-label="播放速度">${options(
    [
      ["0.25", "¼×"],
      ["0.5", "½×"],
      ["1", "1×"],
      ["2", "2×"],
    ],
  )}</select><button id="try">在模拟器中查看${icon("arrow")}</button></div></div>
</div></section>
<aside>
<div class="heading"><h1 id="title"></h1><code id="id"></code></div>
<div id="tabs"><button data-tab="0" class="active">概览</button><button data-tab="1">详细数据</button><button data-tab="2">模拟测试</button></div>
<article id="article"></article></aside>
<footer><button id="menu">${icon("list")}<span>全部条目</span><small>${data.entries.length}</small></button>
${btn("prev", "prev", "上一个条目")}<div id="strip"></div>${btn("next", "next", "下一个条目")}</footer>
</main>`,
);
const query = byId<HTMLInputElement>("query"),
  filter = byId<HTMLSelectElement>("filter");
filter.hidden = filter.options.length < 2;
let current =
  data.entries.find((e) => e.info.animation && e.model) ??
  data.entries.find((e) => e.model) ??
  data.entries[0];
let demo = false,
  tab = 0;
const log: string[] = [];
function note(s: string) {
  log.unshift(s);
  log.length = Math.min(40, log.length);
  if (byId("events")) byId("events").textContent = log.join("\n");
}
let stage: ReturnType<typeof createStage> | undefined;
try {
  stage = createStage(byId("canvas"), data, note);
} catch (err) {
  byId("canvas").textContent = "3D 预览需要启用 WebGL 2。仍可浏览图鉴数据。";
  console.warn(err);
}
const numbers = new Map(data.entries.map((e, i) => [e, i]));
let filtered: Entry[] = [];
function glyph(e: Entry) {
  const key = e.model ? undefined : (e.icon ?? e.texture);
  const picture =
    e.model && e.texture && stage
      ? `<canvas data-portrait="${numbers.get(e)}" aria-hidden="true"></canvas>`
      : key
        ? `<img loading="lazy" alt="" src="${data.textures[key]}">`
        : icon(
            e.kind === "particles"
              ? "star"
              : e.kind === "design"
                ? "book"
                : e.kind === "rules"
                  ? "tag"
                  : "cube",
          );
  return `<span class="glyph">${picture}</span>`;
}
function entryButton(e: Entry, rail = false) {
  const active = current === e;
  return `<button class="${rail ? "specimen" : "row"}${active ? " active" : ""}" aria-current="${active}" data-i="${numbers.get(e)}">${glyph(e)}<span>${escape(e.title)}<small>${escape(rail ? label(e.kind) : e.id)}</small></span>${!rail && active ? icon("next") : ""}</button>`;
}
function rail() {
  const list = data.entries;
  const i = numbers.get(current)!;
  const first = Math.max(0, Math.min(i - 2, list.length - 5));
  const strip = byId("strip");
  strip.innerHTML = list
    .slice(first, first + 5)
    .map((e) => entryButton(e, true))
    .join("");
  const active = strip.querySelector<HTMLElement>(".active");
  if (active) strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.clientWidth) / 2;
  byId<HTMLButtonElement>("prev").disabled = byId<HTMLButtonElement>("next").disabled =
    list.length < 2;
}
function renderList() {
  stage?.thumbs.clear();
  watchPortraits(byId("strip"));
  const q = query.value.trim().toLowerCase();
  const groups = new Map<string, Entry[]>();
  const source = filter.value
    ? [...data.entries].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    : data.entries;
  for (const e of source) {
    if (filter.value && e.tab !== filter.value) continue;
    if (
      ![e.title, e.id, e.info.intent, e.group, e.tab, label(e.kind)]
        .join(" ")
        .toLowerCase()
        .includes(q)
    )
      continue;
    const group = filter.value ? (e.group ?? e.tab!) : label(e.kind);
    const list = groups.get(group) ?? [];
    list.push(e);
    groups.set(group, list);
  }
  filtered = Array.from(groups.values()).flat();
  byId("index").innerHTML =
    Array.from(
      groups,
      ([group, es]) =>
        `<section><h3>${escape(group)}<small>${es.length}</small></h3>${es.map((e) => entryButton(e)).join("")}</section>`,
    ).join("") || '<p class="empty">没有匹配的条目</p>';
  watchPortraits(byId("index"));
}
function watchPortraits(root: HTMLElement) {
  root
    .querySelectorAll<HTMLCanvasElement>("canvas[data-portrait]")
    .forEach((canvas) =>
      stage?.thumbs.watch(canvas, data.entries[Number(canvas.dataset.portrait)]),
    );
}
function move(delta: number) {
  const list = data.entries;
  const i = numbers.get(current)!;
  select(list[(i + delta + list.length) % list.length]);
}
function directory(open: boolean) {
  document.body.classList.toggle("menu", open);
  if (open) {
    renderList();
    query.focus();
    query.select();
  } else {
    query.blur();
    byId("index").replaceChildren();
  }
}
const names: Record<string, string> = {
  health: "生命值",
  attackDamage: "攻击伤害",
  movement: "移动速度",
  followRange: "追踪距离",
  gravity: "重力",
  spawnable: "自然生成",
  knockbackResistance: "击退抗性",
  navigation: "移动方式",
  size: "碰撞尺寸",
  maxStackSize: "堆叠上限",
  cooldown: "冷却",
  destroyTime: "破坏时间",
  explosionResistance: "爆炸抗性",
  light: "亮度",
  dropsSelf: "掉落自身",
  tickInterval: "更新间隔",
  texture: "贴图",
  duration: "持续时间",
  kind: "类型",
  station: "工作站",
  description: "描述",
  result: "产物",
  ingredients: "材料",
  food: "食用效果",
  equipment: "装备",
  weapon: "武器",
  use: "使用方式",
  tool: "工具",
  container: "容器",
  behaviors: "行为目标",
  events: "事件",
  stateMachine: "状态机",
  triggers: "触发条件",
  client: "客户端表现",
  states: "状态",
  animation: "动画",
  actions: "动作",
  id: "标识符",
  definition: "定义",
  pattern: "合成布局",
  key: "材料对照",
  width: "宽度",
  height: "高度",
  controller: "控制器",
  onMeleeHit: "近战命中",
  displayName: "显示名称",
  model: "模型",
  variables: "变量",
  damageResistance: "伤害抗性",
  range: "范围",
  loot: "掉落",
  amount: "数量",
  item: "物品",
  condition: "条件",
  priority: "优先级",
  speed: "速度",
  targets: "目标平台",
  mode: "模式",
  data: "数据",
};
function text(value: unknown): string {
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "object") return JSON.stringify(value);
  return (
    (
      {
        fly: "飞行",
        walk: "步行",
        swim: "游泳",
        amphibious: "水陆两栖",
        shaped: "有序合成",
        shapeless: "无序合成",
      } as Record<string, string>
    )[String(value)] ?? String(value)
  );
}
const rows = (pairs: unknown[][]) =>
  "<dl>" +
  pairs.map(([k, val]) => `<div><dt>${escape(k)}</dt><dd>${escape(val)}</dd></div>`).join("") +
  "</dl>";
const section = (title: string, html: string) =>
  html ? `<section><h2>${title}</h2>${html}</section>` : "";
function overview(e: Entry) {
  const fields: string[][] = [];
  for (const [k, caption] of Object.entries(names)) {
    const value = e.details[k];
    if (value === undefined || ["id", "texture", "displayName"].includes(k)) continue;
    if (k === "size" && typeof value === "object" && value) {
      const size = value as { width: number; height: number };
      fields.push([caption, size.width + " × " + size.height + " 格"]);
    } else if (typeof value !== "object")
      fields.push([
        caption,
        text(value) + (["cooldown", "tickInterval", "duration"].includes(k) ? " 刻" : ""),
      ]);
  }
  if (e.kind === "rules") {
    const actions = e.details.actions as {
      op: string;
      text?: string;
      item?: string;
      count?: number;
    }[];
    for (const a of actions)
      fields.push([
        (
          {
            message: "发送消息",
            give: "给予物品",
            tag: "玩家标签",
            if: "条件判断",
            hud: "显示界面",
            run: "执行命令",
          } as Record<string, string>
        )[a.op] ?? a.op,
        a.text ?? (a.item ? a.item + " × " + (a.count ?? 1) : text(a)),
      ]);
  }
  if (e.kind === "recipes") {
    const r = e.details.result as { item: string; count?: number };
    if (r) fields.push(["产物", r.item + " × " + (r.count ?? 1)]);
    for (const key of ["pattern", "key", "ingredients", "ingredient", "cookingTicks"])
      if (e.details[key]) fields.push([names[key] ?? key, text(e.details[key])]);
  }
  if (e.kind === "particles") {
    const definition = e.details.definition as
      { emitter?: { rate?: { kind: string } }; particle?: { lifetime?: number } } | undefined;
    if (definition?.emitter?.rate)
      fields.push([
        "发射方式",
        definition.emitter.rate.kind === "steady" ? "连续发射" : "瞬时发射",
      ]);
    if (typeof definition?.particle?.lifetime === "number")
      fields.push(["粒子寿命", definition.particle.lifetime + " 秒"]);
  }
  for (const [action, event] of Object.entries(e.triggers ?? {})) {
    const next = e.events?.[event]?.to;
    fields.push([label(action), next ? "进入" + label(next) : event]);
  }
  if (e.tab) fields.push(["创造栏", [e.tab, e.group].filter(Boolean).join(" / ")]);
  if (e.model)
    fields.push([
      "模型",
      e.model.bones.length +
        " 骨骼 · " +
        e.model.bones.reduce((n, b) => n + (b.cubes?.length ?? 0), 0) +
        " 立方体",
    ]);
  const info = e.info;
  const states = Object.entries(e.states?.states ?? {})
    .map(([id, s]) => {
      const to = s.after && e.events?.[s.after.event]?.to;
      const duration = s.after ? ` · ${s.after.ticks / 20} 秒${to ? " → " + label(to) : ""}` : "";
      return `<button class="state" data-state="${escape(id)}">${icon("play")}${escape(label(id) + duration)}<small>${escape(id)}</small></button>`;
    })
    .join("");
  const events =
    e.kind === "entities" ? [] : Object.keys((e.details.events ?? {}) as object).map(label);
  const visible = [...(e.goals ?? []).map(label), ...events]
    .map((t) => `<span class="pill">${escape(t)}</span>`)
    .join("");
  const summary =
    info.intent ??
    (e.kind === "entities"
      ? [
          e.flying ? "可在空中移动。" : "",
          e.power ? "每次攻击造成 " + e.power + " 点伤害。" : "",
          e.goals?.length ? "行为包括" + e.goals.map(label).join("、") + "。" : "",
        ].join("")
      : "");
  const asset = e.icon ?? e.texture;
  return (
    (summary ? `<p class="intro">${escape(summary)}</p>` : "") +
    section("基础属性", fields.length ? rows(fields) : "") +
    section("行为与动作", visible + states) +
    section("作者备注", info.notes ? `<p>${escape(info.notes)}</p>` : "") +
    section(
      "游戏内验证",
      info.steps
        ? "<ol>" + info.steps.map((s) => "<li>" + escape(s) + "</li>").join("") + "</ol>"
        : "",
    ) +
    section(
      "资源",
      asset
        ? `<div class="asset"><img src="${data.textures[asset]}" alt="纹理"><code>${escape(asset)}</code></div>`
        : "",
    ) +
    section("适用目标", data.targets.map((t) => `<span class="pill">${escape(t)}</span>`).join(""))
  );
}
function details(obj: Record<string, unknown>) {
  return Object.entries(obj)
    .map(
      ([key, value]) =>
        `<details><summary>${escape(names[key] ?? key)} <small>${escape(names[key] ? key : "")}</small></summary><pre>${escape(JSON.stringify(value, null, 2))}</pre></details>`,
    )
    .join("");
}
function sidebar() {
  document
    .querySelectorAll("#tabs button")
    .forEach((el, i) => el.classList.toggle("active", i === tab));
  const e = current;
  byId("article").innerHTML =
    tab === 0
      ? overview(e)
      : tab === 1
        ? section("声明数据", details(e.details)) +
          section(
            "模型与动画",
            details({
              ...(e.model ? { geometry: e.model } : {}),
              ...(e.clips.length ? { clips: e.clips } : {}),
            }),
          )
        : `<section class="commands">
<div class="actions"><button id="lock">${icon("aim")}锁定鼠标<kbd>L</kbd></button><button id="camera">${icon("camera")}<span id="cameraMode">${document.body.classList.contains("first") ? "第三人称" : "第一人称"}</span><kbd>V</kbd></button><button id="hit">攻击<kbd>F</kbd></button><button id="use">交互<kbd>E</kbd></button></div>
<div id="inspect"></div>
<div class="snapshots"><button id="save">${icon("save")}保存快照</button><button id="rewind">恢复快照</button><button id="restart">重开</button></div>
<details class="help"><summary>操作说明</summary><p>WASD 移动，双击 W 疾跑，Shift 潜行，空格跳跃。拖动转向或按 L 锁定鼠标，Esc 释放。左键挖掘或攻击，右键放置或交互。数字键切换快捷栏，中键选取方块。</p></details></section>` +
          section(
            "切换状态",
            Object.keys(e.states?.states ?? {})
              .map(
                (s) =>
                  `<button class="state" data-state="${escape(s)}">${icon("play")}${escape(label(s))}</button>`,
              )
              .join(""),
          ) +
          section("事件记录", '<pre id="events">' + escape(log.join("\n")) + "</pre>") +
          '<p class="notice">简化模拟支持方块、基础目标、声明式状态与部分规则。原生引擎、脚本回调和实时 IK 需在游戏中验证。</p>';
  byId("article").scrollTop = 0;
}
function select(e: Entry, world = demo) {
  current = e;
  demo = world;
  tab = demo ? 2 : 0;
  log.length = 0;
  document.body.classList.remove("first");
  document.body.classList.toggle("demo", demo);
  byId("demo").classList.toggle("active", demo);
  byId("read").classList.toggle("active", !demo);
  byId("number").textContent = "Fig. " + String(numbers.get(e)! + 1).padStart(2, "0");
  byId("caption").textContent = label(e.kind);
  byId("view").classList.toggle("flat", !e.model && !!e.texture && e.kind !== "blocks");
  byId("title").textContent = demo && data.world ? data.name : e.title;
  byId("title").title = byId("title").textContent!;
  byId("id").textContent =
    demo && data.world ? "手持 · " + e.title : e.id.includes(":") ? e.id : data.id + ":" + e.id;
  stage?.start(e, world);
  byId("chooser").innerHTML = demo
    ? ""
    : e.clips.length
      ? `${icon("orbit")}<select aria-label="演示动画" id="clip">${options(e.clips.map((c, i) => [String(i), label(c.id.split(".").at(-1)!) + (c.partial ? " · 部分轨道" : "")]))}</select>`
      : "<span>" +
        (e.model || e.texture
          ? e.model || e.kind === "blocks"
            ? "静态模型"
            : label(e.kind) + "贴图"
          : e.kind === "entities"
            ? "碰撞尺寸示意"
            : "玩家比例示意") +
        "</span>";
  if (byId("clip") && stage?.animation)
    byId<HTMLSelectElement>("clip").value = String(e.clips.indexOf(stage.animation));
  byId("hint").textContent = demo
    ? "WASD 移动　空格 跳跃　V 视角　L 锁定鼠标"
    : "拖动旋转　·　滚轮缩放";
  byId("progress").hidden = demo || !e.clips.length;
  byId("total").hidden = demo || !e.clips.length;
  byId("spin").hidden = demo;
  byId("view").classList.toggle("still", !demo && !e.clips.length);
  byId("status").hidden = !demo;
  stage?.thumbs.clear();
  rail();
  watchPortraits(byId("strip"));
  sidebar();
}
byId("strip").onclick = byId("index").onclick = (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>("[data-i]");
  if (!el) return;
  select(data.entries[Number(el.dataset.i)]);
  directory(false);
};
query.oninput = filter.onchange = renderList;
byId("tabs").onclick = (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (!el) return;
  tab = Number(el.dataset.tab);
  if (tab === 2 && !demo) select(current, true);
  else sidebar();
};
byId("article").onclick = (ev) => {
  if (!stage) return;
  const el = (ev.target as HTMLElement).closest("button");
  if (!el) return;
  if (el.dataset.state) {
    const name = el.dataset.state;
    if (!demo) select(current, true);
    const actor = stage.sim.actors[0];
    if (actor) stage.sim.transition(actor, name);
  }
  if (el.id === "hit") stage.action("hurt");
  if (el.id === "use") stage.action("interact");
  if (el.id === "lock") void stage.lock();
  if (el.id === "camera") toggleView();
  if (el.id === "save") stage.checkpoint();
  if (el.id === "rewind") stage.rewind();
  if (el.id === "restart") select(current, true);
};
byId("menu").onclick = byId("find").onclick = () => directory(true);
byId("close").onclick = byId("shade").onclick = () => directory(false);
byId("next").onclick = () => move(1);
byId("prev").onclick = () => move(-1);
byId("try").onclick = byId("demo").onclick = () => select(current, true);
byId("read").onclick = () => select(current, false);
byId("home").onclick = () => stage?.home();
byId("spin").onclick = () => {
  stage?.spin();
  byId("spin").classList.toggle("active", !!stage?.spinning);
};
byId("full").onclick = () => document.body.classList.toggle("full");
byId("step").onclick = () => stage?.step();
byId("play").onclick = () => stage?.toggle();
byId<HTMLSelectElement>("speed").value = "1";
byId("speed").onchange = (ev) => stage?.speed(Number((ev.target as HTMLSelectElement).value));
byId("chooser").onchange = (ev) =>
  stage?.clip(current.clips[Number((ev.target as HTMLSelectElement).value)]);
byId("progress").oninput = (ev) =>
  stage?.seek(
    (Number((ev.target as HTMLInputElement).value) / 1000) * (stage.animation?.duration ?? 1),
  );
function toggleView() {
  if (!stage || !demo) return;
  const first = stage.view();
  document.body.classList.toggle("first", first);
  if (byId("cameraMode")) byId("cameraMode").textContent = first ? "第三人称" : "第一人称";
}
window.addEventListener("keydown", (e) => {
  if (
    !e.repeat &&
    e.key.toLowerCase() === "v" &&
    !(e.target as Element).matches("input,select,textarea")
  )
    toggleView();
  if (e.key === "Escape") {
    if (document.body.classList.contains("menu")) directory(false);
    else if (!document.pointerLockElement) document.body.classList.remove("full");
  }
  if (e.key === "/" && e.target !== query && !document.pointerLockElement) {
    e.preventDefault();
    document.body.classList.remove("full");
    directory(true);
  }
  if (e.target === query && e.key === "Enter" && filtered.length) {
    select(filtered[0]);
    directory(false);
  }
  if (!demo && !(e.target as Element).matches("input,select,textarea") && !e.altKey && !e.ctrlKey) {
    if (e.key === "ArrowRight") move(1);
    if (e.key === "ArrowLeft") move(-1);
  }
});
select(current, !!data.world);
let wasPlaying: boolean | undefined;
function setText(id: string, text: string) {
  const el = byId(id);
  if (el.textContent !== text) el.textContent = text;
}
setInterval(() => {
  if (!stage) return;
  const sim = stage.sim,
    p = sim.player,
    a = sim.actors[0],
    duration = stage.animation?.duration ?? 0;
  const time =
    duration && !(!stage.playing && stage.time === duration) ? stage.time % duration : stage.time;
  setText("time", demo ? sim.tick + " t" : time.toFixed(1) + " s");
  setText("total", duration.toFixed(1) + " s");
  if (wasPlaying !== stage.playing) {
    wasPlaying = stage.playing;
    byId("play").innerHTML = icon(stage.playing ? "pause" : "play");
  }
  if (!demo && duration)
    byId<HTMLInputElement>("progress").value = String((time * 1000) / duration);
  if (demo) {
    setText("health", p.health + " / 20");
    setText("actor", a ? label(a.state) + "　" + a.health + " HP" : "");
    const inspect = byId("inspect");
    if (inspect) {
      const html = rows([
        ["玩家坐标", [p.x, p.y, p.z].map((n) => n.toFixed(1)).join(" / ")],
        ["背包", Object.keys(p.inventory).length ? JSON.stringify(p.inventory) : "空"],
      ]);
      if (inspect.dataset.value !== html) {
        inspect.innerHTML = html;
        inspect.dataset.value = html;
      }
    }
  }
}, 100);
