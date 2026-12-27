import test from "node:test";
import { defineMod } from "../sdk/index.mts";
import { lower } from "../lib/compiler/rules/commands.mts";
import { preview } from "../lib/dev/preview/rules.mts";
import { config } from "../lib/project/config.mts";
import { bedrockHuds } from "../lib/platforms/bedrock/ui/hud.mts";
import { bedrockScreens } from "../lib/platforms/bedrock/ui/screen.mts";
import { screenPlan } from "../lib/compiler/ui/screen.mts";
import type { Files } from "../lib/build/artifacts.mts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { build } from "../lib/build/build.mts";
import { startHudPreview } from "../lib/dev/ui/preview.mts";
import {
  createLookPointer,
  drawPattern,
  tracePoints,
  type HudPointerEvent,
} from "../sdk/ui/index.mts";
import { lock } from "../examples/hud-gestures/src/lock.mts";
import { createHudRuntime } from "../sdk/ui/runtime.mts";
import {
  defineScreen,
  Pressable,
  Animated,
  Animate,
  FadeIn,
  Text,
  Row,
  Column,
} from "../sdk/ui/index.mts";
import { layoutHud, resolveHud } from "../sdk/ui/layout.mts";
import { spawnSync } from "node:child_process";

const root = resolve("examples/hud-gestures");
const z: HudPointerEvent[] = [
  { type: "down", x: 18, y: 18 },
  { type: "move", x: 90, y: 18 },
  { type: "move", x: 18, y: 90 },
  { type: "up", x: 90, y: 90 },
];

test("stroke orders targets, handles zero length and misses, and never repeats a dot", () => {
  const a = { x: 0, y: 0 },
    b = { x: 10, y: 0 };
  const tangent = { x: 6, y: 2 };
  assert.deepEqual(tracePoints([a, b, tangent], b, a, 2), [b, tangent, a]);
  assert.deepEqual(tracePoints([a, b], a, a, 2), [a]);
  assert.deepEqual(tracePoints([a, b], { x: 4, y: 3 }, { x: 4, y: 0 }, 2), []);
  const options = { spacing: 36, radius: 11 };
  const start = drawPattern(lock.state, z[0], options);
  const right = drawPattern(start, z[1], options);
  assert.deepEqual(right.path, [1, 2, 3]);
  assert.deepEqual(drawPattern(right, { type: "move", x: 18, y: 18 }, options).path, [1, 2, 3]);
  assert.deepEqual(drawPattern(right, { type: "cancel" }, options).path, []);
  assert.deepEqual(drawPattern(start, { type: "up", x: 90, y: 54 }, options).path, [1, 6]);
  assert.deepEqual(drawPattern(start, { type: "up", x: 126, y: 126 }, options).path, [1, 5, 9]);
});

test("look cursor wraps at 180, stops at edges, emits button changes while stationary", () => {
  const sample = createLookPointer({ width: 109, height: 109 });
  const next = (yaw: number, down = false) => sample({ yaw, pitch: 0 }, down);
  assert.deepEqual(next(179), { type: "move", x: 54, y: 54 });
  assert.equal(next(179), undefined);
  assert.deepEqual(next(-179, true), { type: "down", x: 58, y: 54 });
  assert.deepEqual(next(-100, true), { type: "move", x: 108, y: 54 });
  assert.deepEqual(next(-101, true), { type: "move", x: 106, y: 54 });
  assert.deepEqual(next(-101), { type: "up", x: 106, y: 54 });
});

test("each player has independent input, cancellation discards a partial trace and release commits", () => {
  const a = { id: "a" },
    b = { id: "b" };
  const packets: string[] = [];
  const hud = createHudRuntime(
    "rune_lock",
    { runInterval: () => 1, clearRun() {} },
    {
      players: () => [a, b],
      refresh: true,
      send: (_id, _frame, wire) => packets.push(wire!),
    },
  );
  hud.show(a, lock);
  hud.show(b, lock);
  hud.pointer(a, lock, z[0]);
  hud.pointer(b, lock, z[0]);
  hud.pointer(a, lock, z[1]);
  assert.deepEqual(hud.pointer(b, lock, { type: "cancel" }).path, []);
  assert.deepEqual(hud.pointer(b, lock, z[3]).path, []);
  assert.equal(hud.pointer(a, lock, z[2]).unlocked, false);
  assert.equal(hud.pointer(a, lock, z[3]).unlocked, true);
  assert.equal(hud.pointer(a, lock, z[0]).unlocked, false);
  assert.equal(hud.pointer(a, lock, z[3]).unlocked, false);
  assert.equal(new Set(packets.map((p) => Buffer.byteLength(p))).size, 1);
  hud.hide(a);
  assert.throws(() => hud.pointer(a, lock, z[0]), /not active/);
});

test("HUD preview evaluates the same handler across successive batches and rejects malformed input", async () => {
  const preview = await startHudPreview(root);
  try {
    const send = (events: unknown, state = {}) =>
      fetch(preview.url + "/api/frame", {
        method: "POST",
        body: JSON.stringify({ id: "runes", events, state }),
      });
    const first = await (await send(z.slice(0, 2))).json();
    assert.deepEqual(first.state.path, [1, 2, 3]);
    const end = await (await send(z.slice(2), first.state)).json();
    assert.equal(end.state.unlocked, true);
    assert.deepEqual(end.state.path, [1, 2, 3, 5, 7, 8, 9]);
    assert.equal(
      end.draw.filter((d: { texture?: string }) => d.texture?.endsWith("lit.png")).length,
      7,
    );
    const lines = end.draw.filter((d: { texture?: string }) => d.texture?.includes("/strokes/"));
    assert.equal(lines.length, 6);
    const png = await fetch(preview.url + "/asset?path=" + encodeURIComponent(lines[0].texture));
    assert.equal(png.headers.get("content-type"), "image/png");
    const data = Buffer.from(await png.arrayBuffer());
    assert.equal(data.readUInt32BE(16), lines[0].width);
    assert.equal(data.readUInt32BE(20), lines[0].height);
    const held = await (await send([{ type: "down", x: 50, y: 118 }], end.state)).json();
    assert.equal(
      held.draw.find((n: { text: string }) => n.text === "从左上角画 Z").motion.length,
      33,
    );
    assert.deepEqual(held.state.path, end.state.path);
    assert.equal((await send([{ type: "down", x: null, y: 99 }])).status, 400);
  } finally {
    await preview.close();
  }
});

test("Pressable captures the pointer on a standalone button and animates only its active face", () => {
  const button = Pressable(Text("rest", { width: 40 }), {
    pressed: Animated(Text("drawing", { width: 40 }), Animate(6, FadeIn())),
  });
  const screen = defineScreen({
    id: "buttons",
    title: "Buttons",
    body: Column([Text("top"), Row([button, button], { gap: 5 })]),
  });
  const pressed = screen.onPointer!(screen.state, { type: "down", x: 55, y: 14 });
  const moved = screen.onPointer!(pressed, { type: "move", x: 9, y: 14 });
  assert.equal(moved.held, 1);
  const draw = resolveHud(
    layoutHud(screen as unknown as Parameters<typeof layoutHud>[0], moved),
    moved,
  ).draw;
  assert.deepEqual(
    draw.filter((d) => d.kind === "text").map((d) => [d.text, d.animation?.duration]),
    [
      ["top", undefined],
      ["rest", undefined],
      ["drawing", 6],
      ["Buttons", undefined],
    ],
  );
  assert.equal(screen.onPointer!(moved, { type: "up", x: 0, y: 0 }).held, -1);
  assert.equal(screen.onPointer!(pressed, { type: "cancel" }).held, -1);
  assert.equal(screen.screen?.grid, undefined);
  const files: Files = {
    "rune_lock_BP/manifest.json": '{"dependencies":[]}',
    "rune_lock_BP/scripts/main.js": "",
  };
  bedrockScreens(config(root), [screenPlan(screen.screen!)], files);
  const output = String(files["rune_lock_RP/ui/rw_rune_lock_screens.json"]);
  assert.doesNotMatch(output, /pick_|submit_match|line_1/);
  assert.match(output, /widget_1/);
  assert.match(output, /held_alpha/);
});
test("wrong strokes remain drawn until retry and a separate hold never adds a dot", () => {
  const send = lock.onPointer!;
  const a = send(lock.state, { type: "down", x: 18, y: 54 });
  const b = send(a, { type: "move", x: 90, y: 54 });
  assert.deepEqual(b.path, [4, 5, 6]);
  assert.equal(b.failed, false);
  const missed = send(b, { type: "up", x: 90, y: 90 });
  assert.deepEqual(missed.path, [4, 5, 6, 9]);
  assert.equal(missed.failed, true);
  const hold = send(missed, { type: "down", x: 50, y: 118 });
  assert.equal(hold.held, 0);
  assert.deepEqual(send(hold, { type: "up", x: 50, y: 54 }).path, missed.path);
  const result = z.reduce((state, event) => send(state, event), missed);
  assert.equal(result.unlocked, true);
  assert.equal(result.failed, false);
});

type Binding = {
  source_control_name?: string;
  source_property_name: string;
  target_property_name: string;
};
// Evaluate the boolean subset emitted by the UI backend with synthetic native press stamps.
function evaluate(expr: string, values: Record<string, boolean>) {
  let v = expr.replace(/#\w+/g, (k) => (values[k] ? "1" : "0"));
  for (;;) {
    const next = v
      .replace(/\(not ([01])\)/g, (_, n) => (n === "0" ? "1" : "0"))
      .replace(/\(([01](?: (?:and|or) [01])*)\)/g, (_, s: string) =>
        s.split(" or ").some((term) => !term.includes("0")) ? "1" : "0",
      );
    if (next === v) break;
    v = next;
  }
  assert.match(v, /^[01]$/);
  return v === "1";
}
test("Bedrock records arbitrary paths independently of submit, opens on explicit item use and reports both results", async () => {
  assert.equal(existsSync(resolve(root, "compilers")), false);
  assert.equal(
    JSON.parse(readFileSync(resolve(root, "rimeweave.json"), "utf8")).compilerModules,
    undefined,
  );
  const [artifact] = await build(root, "bedrock", false, { minecraft: "1.26.32" });
  const files = unzipSync(readFileSync(artifact));
  const ui = JSON.parse(strFromU8(files["rune_lock_RP/ui/rw_rune_lock_screens.json"]));
  assert.deepEqual(
    Object.keys(files)
      .filter((p) => p.includes("textures/ui/runes/"))
      .sort(),
    ["rune_lock_RP/textures/ui/runes/idle.png", "rune_lock_RP/textures/ui/runes/lit.png"],
  );
  const overlay = ui.rw_rune_lock_screens.controls[1].screen_runes;
  const { body, background } = Object.assign({}, ...overlay.controls);
  assert.equal(background.keep_ratio, false);
  const controls = Object.assign({}, ...body.controls);
  assert.equal(Object.keys(controls).filter((k) => k.startsWith("pick_")).length, 81);
  assert.equal(Object.keys(controls).filter((k) => k.startsWith("line_")).length, 36);
  for (const name of Object.keys(controls).filter((k) => k.startsWith("line_"))) {
    const line = controls[name];
    const link = name.replace("line_", "#link");
    assert.equal(line.keep_ratio, false);
    assert.deepEqual(line.bindings, [
      {
        binding_type: "view",
        source_control_name: "slot_9",
        resolve_sibling_scope: true,
        source_property_name: link,
        target_property_name: "#visible",
      },
    ]);
    assert.equal(controls.slot_9.property_bag[link], false);
  }
  assert.ok(controls.widget_0.pressed_control);
  assert.equal(ui.rw_rune_lock_screens_runes_0_held_alpha.anim_type, "alpha");
  assert.equal(ui.rw_rune_lock_screens_runes_0_held_offset.anim_type, "offset");
  for (const [, texture] of JSON.stringify(ui).matchAll(/"texture":"(textures\/[^"]+)"/g))
    assert.ok(files["rune_lock_RP/" + texture + ".png"], texture);
  function check(path: number[], match: boolean) {
    const state: Record<string, Record<string, boolean>> = {};
    function run(name: string) {
      const result: Record<string, boolean> = {};
      for (const b of controls[name].bindings as Binding[]) {
        if (b.target_property_name !== "#visible")
          assert.ok(Object.hasOwn(controls[name].property_bag, b.target_property_name));
        result[b.target_property_name] = evaluate(
          b.source_property_name,
          b.source_control_name ? state[b.source_control_name] : result,
        );
      }
      return (state[name] = result);
    }
    for (let i = 1; i <= 9; i++) {
      for (let id = 1; id <= 9; id++) {
        const key = "pick_" + i + "_" + id;
        const bindings = controls[key].bindings as Binding[];
        const active = bindings.find((b) => b.target_property_name === "#visible")!;
        const input: Record<string, boolean> = {};
        for (const binding of bindings) {
          if (
            !binding.source_control_name?.startsWith("slot_") ||
            binding.target_property_name === "#full"
          )
            continue;
          input[binding.target_property_name] =
            state[binding.source_control_name][binding.source_property_name];
        }
        assert.equal(
          evaluate(active.source_property_name, input),
          i <= path.length + 1 && !path.slice(0, i - 1).includes(id),
        );
        state[key] = { "#recorded": path[i - 1] === id };
      }
      run("slot_" + i);
    }
    for (let id = 1; id <= 9; id++) {
      assert.equal(run("dot_" + id)["#visible"], !path.includes(id));
      assert.equal(
        run("visited_" + id)["#visible"],
        path.includes(id),
        "dot " + id + " in " + path,
      );
    }
    for (const key of Object.keys(controls).filter((k) => k.startsWith("line_"))) {
      const [, a, b] = key.split("_").map(Number);
      assert.equal(
        run(key)["#visible"],
        path.some(
          (n, i) => i > 0 && Math.min(n, path[i - 1]) === a && Math.max(n, path[i - 1]) === b,
        ),
        key,
      );
    }
    assert.equal(run("submit_match")["#visible"], match);
    assert.equal(run("submit_miss")["#visible"], !!path.length && !match);
  }
  check([], false);
  for (let id = 1; id <= 9; id++) check([id], false);
  const screenshotPath = [1, 2, 3, 4, 7, 8, 5, 6, 9];
  for (let n = 2; n <= 9; n++) check(screenshotPath.slice(0, n), false);
  check([...screenshotPath].reverse(), false);
  for (const key of Object.keys(controls).filter((k) => k.startsWith("line_"))) {
    const [, a, b] = key.split("_").map(Number);
    const link = key.replace("line_", "#link");
    for (let id = 1; id <= 9; id++) {
      const used = (controls.slot_9.bindings as Binding[]).find(
        (v) => v.target_property_name === "#used" + id,
      )!;
      assert.equal(
        evaluate(used.source_property_name, { [link]: true }),
        id === a || id === b,
        key + " -> " + id,
      );
    }
  }
  check([2, 4, 5, 6, 8, 7], false);
  check([4, 5, 6, 9], false);
  check([9, 8, 7, 4, 5, 6, 3, 2, 1], false);
  for (let a = 1; a <= 9; a++) for (let b = 1; b <= 9; b++) if (a !== b) check([a, b], false);
  check([6, 2, 4], false);
  check([1, 2, 3, 5, 7, 8], false);
  check([1, 2, 3, 5, 7, 8, 9], true);
  check([1, 2, 3, 5, 7, 8, 9, 6], false);
  let receive!: (e: { id: string; message: string; sourceEntity: unknown }) => void;
  let interact!: (e: {
    player: unknown;
    itemStack: { typeId: string };
    isFirstEvent: boolean;
  }) => void;
  const commands: string[] = [];
  const messages: string[] = [];
  const player = {
    sendMessage(text: string) {
      messages.push(text);
    },
    id: "viewer",
    typeId: "minecraft:player",
    runCommand(command: string) {
      commands.push(command);
      const fn = command.replace(/^function /, "");
      const [op, id, message] = strFromU8(files["rune_lock_BP/functions/" + fn + ".mcfunction"])
        .trim()
        .split(" ");
      assert.equal(op, "scriptevent");
      receive({ id, message, sourceEntity: player });
    },
  };
  const opened: string[] = [];
  const globals = globalThis as Record<string, unknown>;
  globals.__rwSlide = {
    system: {
      runInterval() {},
      run(fn: () => void) {
        fn();
      },
      afterEvents: {
        scriptEventReceive: {
          subscribe(fn: typeof receive) {
            receive = fn;
          },
        },
      },
    },
    world: {
      beforeEvents: {
        playerInteractWithBlock: {
          subscribe(fn: typeof interact) {
            interact = fn;
          },
        },
      },
    },
    ActionFormData: class {
      name = "";
      title(name: string) {
        this.name = name;
        return this;
      }
      body() {
        return this;
      }
      button() {
        return this;
      }
      async show() {
        opened.push(this.name);
        return { canceled: false, selection: opened.length - 1 };
      }
    },
  };
  const url = (source: string) =>
    "data:text/javascript;base64," + Buffer.from(source).toString("base64");
  const api = url("export const {world,system,ActionFormData}=globalThis.__rwSlide;");
  try {
    const source = strFromU8(files["rune_lock_BP/scripts/screens.js"]);
    assert.doesNotMatch(source, /isSneaking|getRotation|setTitle|getEquipment|prismarine_shard/);
    const main = strFromU8(files["rune_lock_BP/scripts/main.js"]).replace(
      'import "./screens.js";',
      "",
    );
    for (const code of [source, main])
      await import(url(code.replace(/from "@minecraft\/server(?:-ui)?"/g, 'from "' + api + '"')));
    const use = (typeId = "minecraft:prismarine_shard", isFirstEvent = true) =>
      interact({ player, itemStack: { typeId }, isFirstEvent });
    use("minecraft:stick");
    use(undefined, false);
    receive({ id: "other:screen", message: "runes", sourceEntity: player });
    receive({ id: "rune_lock:screen", message: "unknown", sourceEntity: player });
    assert.equal(opened.length, 0);
    use();
    use();
    await Promise.resolve();
    assert.equal(opened.length, 1);
    assert.ok(overlay.bindings[1].source_property_name.includes(opened[0]));
    use();
    await Promise.resolve();
    assert.equal(opened.length, 2);
    assert.equal(commands.length, 3);
    assert.deepEqual(messages, ["图案错误，请重试", "已解锁"]);
  } finally {
    delete globals.__rwSlide;
  }
});

test("NetEase packaged touch callbacks draw a miss, retry, cancel and sweep a Z", async () => {
  const [artifact] = await build(root, "netease", false);
  const files = unzipSync(readFileSync(artifact));
  assert.ok(files["resource_pack/ui/rw_rune_lock_screens.json"]);
  assert.match(strFromU8(files["behavior_pack/rimeweave_rune_lock/modMain.py"]), /ScreenClient/);
  const py = strFromU8(files["behavior_pack/rimeweave_rune_lock/screens.py"]);
  assert.doesNotMatch(py, /GetCarriedItem|prismarine_shard/);
  const server = strFromU8(files["behavior_pack/rimeweave_rune_lock/server.py"]);
  assert.match(server, /ServerItemUseOnEvent/);
  assert.match(
    strFromU8(files["behavior_pack/functions/rune_lock/use_on_block_0.mcfunction"]),
    /tag @s add rune_lock.screen.runes/,
  );
  const run = spawnSync("python", ["-X", "utf8", "-"], {
    encoding: "utf8",
    input: `
import types,sys
mod = sys.modules["mod"] = types.ModuleType("mod")
mod.client = sys.modules["mod.client"] = types.ModuleType("mod.client")
api = mod.client.extraClientApi = sys.modules["mod.client.extraClientApi"] = types.ModuleType("mod.client.extraClientApi")
class Base(object):
    def __init__(self,*args):pass
    def GetBaseUIControl(self,name):return self
    def GetGlobalPosition(self):return (100,50)
    def SetVisible(self,value):pass
    def SetText(self,text):self.text=text
api.GetClientSystemCls = api.GetScreenNodeCls = lambda:Base
${py}
opened = []
api.PushScreen = lambda ns, name, params: opened.append(name)
api.RegisterUI = lambda *args: None
api.GetEngineNamespace = api.GetEngineSystemName = lambda: ""
Base.ListenForEvent = lambda *args: None
client = ScreenClient("","")
client.open_screen({"id":"runes"})
assert not opened
client.register({})
client.open_screen({"id":"invalid"})
assert opened == ["runes"]
mod.server = sys.modules["mod.server"] = types.ModuleType("mod.server")
server = mod.server.extraServerApi = sys.modules["mod.server.extraServerApi"] = types.ModuleType("mod.server.extraServerApi")
server.GetServerSystemCls = lambda: Base
server.GetEngineNamespace = server.GetEngineSystemName = server.GetLevelId = lambda: ""
server.GetPlayerList = lambda: ["player"]
commands, tags = [], set()
class Factory:
    def CreateCommand(self, level):return self
    def SetCommand(self, command, player=None):commands.append((command,player))
    def CreateTag(self, player):return self
    def EntityHasTag(self, tag):return tag in tags
    def RemoveEntityTag(self, tag):
        tags.remove(tag)
        return True
server.GetEngineCompFactory = Factory
scope = {}
exec(${JSON.stringify(server)},scope)
rules = scope["Rules"]("","")
rules.NotifyToClient = lambda player,name,event: client.open_screen(event)
rules.use_on_block({"entityId":"player","itemDict":{"newItemName":"minecraft:stick"}})
rules.use_on_block({"entityId":"player","itemDict":{"newItemName":"minecraft:prismarine_shard"}})
assert commands == [("/function rune_lock/use_on_block_0","player")]
tags.add("rune_lock.screen.runes")
rules.Update()
rules.Update()
assert opened == ["runes","runes"] and not tags
s=Screen("","",{"plan":PLANS[0]})
s.board=s.caption=s
def point(x,y):return {"TouchPosX":x+100,"TouchPosY":y+50}
s.down(point(90,54))
s.up(point(18,54))
assert s.path==[6,5,4] and "错误" in s.text
s.down(point(18,18))
s.cancel({})
assert not s.path and not s.last
s.down(point(18,18))
s.move(point(90,18))
s.move(point(18,90))
s.up(point(90,90))
assert s.path==[1,2,3,5,7,8,9] and s.text=="已解锁"
`,
  });
  assert.equal(run.status, 0, run.stderr);
});

test("ordinary HUD can animate a single subtree without enabling input", () => {
  const hud = {
    id: "title",
    anchor: "center" as const,
    state: {},
    root: Row([Text("stable"), Animated(Text("fade"), Animate(7, FadeIn()))]),
  };
  const frame = resolveHud(layoutHud(hud), {});
  assert.deepEqual(
    frame.draw.map((n) => n.animation?.duration),
    [undefined, 7],
  );
  const files: Files = {};
  bedrockHuds(config(root), [hud], files, "resource_pack");
  const ui = Object.values(files)
    .filter((v) => typeof v === "string")
    .join("");
  assert.match(ui, /title_part_1_alpha/);
  assert.doesNotMatch(ui, /title_part_0_alpha|server_form/);
});

test("DragPath composes numbered controls and renders identical strokes without an assets folder", async (t) => {
  const project = mkdtempSync(resolve("test", "screen-dot-"));
  mkdirSync(join(project, "src"));
  writeFileSync(
    join(project, "rimeweave.json"),
    JSON.stringify({
      id: "numbers",
      name: "Numbers",
      version: "1.0.0",
      mode: "rules",
      entry: "src/main.mts",
      targets: ["bedrock", "netease"],
    }),
  );
  writeFileSync(
    join(project, "src/main.mts"),
    `
    import { defineMod } from "@dec-development/rimeweave";
    import { defineScreen, DragPath, Text, Rect, Stack } from "@dec-development/rimeweave/ui";
    export const keypad=defineScreen({
      id:"keys",title:"Keys",
      body:DragPath({
        spacing:30,radius:10,sequence:[1,5,9],
        dot:({id,selected})=>Stack([
          Rect(selected?"#203042":"#112233",18,18),
          Text(id,{width:18,height:18,align:"center",color:selected?"#ffe888":"#fffefe"}),
        ]),
        line:{width:4,color:"#FF0080"},
      }),
    });
    export default defineMod(({firstSeen})=>{firstSeen(player=>player.openScreen(keypad));});
  `,
  );
  const preview = await startHudPreview(project);
  t.after(async () => {
    await preview.close();
    rmSync(project, { recursive: true, force: true });
  });
  const data = await (
    await fetch(preview.url + "/api/frame", {
      method: "POST",
      body: JSON.stringify({
        id: "keys",
        state: {},
        events: [
          { type: "down", x: 15, y: 15 },
          { type: "up", x: 75, y: 75 },
        ],
      }),
    })
  ).json();
  assert.equal(data.state?.unlocked, true, JSON.stringify(data.error));
  const label = data.draw.find((d: { text?: string }) => d.text === "5");
  assert.equal(label.color, "#ffe888");
  const path = data.draw.find((d: { texture?: string }) =>
    d.texture?.includes("/strokes/"),
  ).texture;
  const pixels = Buffer.from(
    await (await fetch(preview.url + "/asset?path=" + path)).arrayBuffer(),
  );
  assert.equal(pixels.readUInt32BE(16), 35);
  for (const target of ["bedrock", "netease"] as const) {
    const [artifact] = await build(project, target, false);
    const files = unzipSync(readFileSync(artifact));
    const prefix = target === "bedrock" ? "numbers_RP/" : "resource_pack/";
    assert.ok(files[prefix + "manifest.json"]);
    assert.ok(pixels.equals(files[prefix + path]));
    const ui = strFromU8(files[prefix + "ui/rw_numbers_screens.json"]);
    assert.match(ui, /"text":"5"/);
    assert.doesNotMatch(ui, /runes|\/idle|\/lit|rise_even|thread/);
  }
  assert.equal(existsSync(join(project, "assets")), false);
});

test("screen actions work in arbitrary rules without a dedicated item or timer", () => {
  const rules = defineMod(({ firstSeen, onItemUseOnBlock }) => {
    firstSeen((player) => player.whenTagged("visitor", (p) => p.openScreen(lock)));
    onItemUseOnBlock("minecraft:stick", (player) => player.message("used"));
    onItemUseOnBlock("minecraft:stick", (player) => player.openScreen(lock));
    onItemUseOnBlock("minecraft:compass", (player) => player.openScreen(lock));
  });
  assert.deepEqual(preview(rules, 10), []);
  const { files, uses, timers } = lower("sample", rules, "fabric");
  assert.equal(uses.length, 2);
  assert.equal(timers.length, 1);
  assert.match(files["use_on_block_0.mcfunction"], /used.*\nrimeweave_sample_screen runes/);
  assert.equal(files["condition_0.mcfunction"], files["use_on_block_1.mcfunction"]);
  assert.throws(
    () =>
      lower(
        "sample",
        defineMod(({ onItemUseOnBlock }) =>
          onItemUseOnBlock("sample:bad id", (player) => player.openScreen(lock)),
        ),
        "fabric",
      ),
    /Invalid item/,
  );
});

test("runtime opens an interactive screen for one player without touching their HUD", () => {
  const calls: string[][] = [];
  const hud = createHudRuntime(
    "sample",
    { runInterval: () => 1, clearRun() {} },
    {
      players: () => [],
      send() {
        assert.fail("unexpected HUD frame");
      },
      open(player, id) {
        calls.push([player, id]);
      },
    },
  );
  hud.open({ id: "alice" }, lock);
  assert.deepEqual(calls, [["alice", "runes"]]);
  hud.dispose();
});

test("a bundled Bedrock runtime callback opens a screen without item hooks or commands", async (t) => {
  const project = mkdtempSync(resolve("test", "screen-runtime-"));
  const globals = globalThis as Record<string, unknown>;
  t.after(() => {
    delete globals.__rwScreenTest;
    rmSync(project, { recursive: true, force: true });
  });
  mkdirSync(join(project, "src"));
  writeFileSync(
    join(project, "rimeweave.json"),
    JSON.stringify({
      id: "trails",
      name: "Trails",
      version: "1.0.0",
      mode: "runtime",
      entry: "src/main.mts",
      targets: ["bedrock"],
    }),
  );
  writeFileSync(
    join(project, "src/main.mts"),
    `
    import { hud, system, world } from "@dec-development/rimeweave/runtime";
    import { defineScreen, Text } from "@dec-development/rimeweave/ui";
    const trail = defineScreen({id:"trail", title:"Trail",body:Text("North")});
    system.runInterval(() => {
      for(const player of world.getPlayers()) if(player.name==="Alice") hud.open(player,trail);
    }, 20);
  `,
  );
  const [path] = await build(project, "bedrock", false);
  const files = unzipSync(readFileSync(path));
  const source = strFromU8(files["trails_BP/scripts/main.js"]);
  const screen = strFromU8(files["trails_BP/scripts/screens.js"]);
  assert.doesNotMatch(screen, /scriptEventReceive|getEquipment/);
  const shown: string[] = [];
  let tick!: () => void;
  globals.__rwScreenTest = {
    world: {
      getAllPlayers: () =>
        ["Alice", "Bob"].map((name) => ({ name, id: name, typeId: "minecraft:player" })),
    },
    system: {
      run(fn: () => void) {
        fn();
      },
      runInterval(fn: () => void) {
        tick = fn;
        return 1;
      },
      clearRun() {},
    },
    ActionFormData: class {
      title() {
        return this;
      }
      body() {
        return this;
      }
      button() {
        return this;
      }
      async show(player: { name: string }) {
        shown.push(player.name);
        return { canceled: true };
      }
    },
  };
  const url = (code: string) =>
    "data:text/javascript;base64," + Buffer.from(code).toString("base64");
  const api = url(
    "export const {world,system,ActionFormData}=globalThis.__rwScreenTest;export class ItemStack{} export class BlockPermutation{} export class MolangVariableMap{}",
  );
  const inject = (code: string) =>
    code.replace(/from "@minecraft\/server(?:-ui)?"/g, 'from "' + api + '"');
  await import(url(inject(source).replace('"./screens.js"', JSON.stringify(url(inject(screen))))));
  assert.deepEqual(shown, []);
  tick();
  assert.deepEqual(shown, ["Alice"]);
});
