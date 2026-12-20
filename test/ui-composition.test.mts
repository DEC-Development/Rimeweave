import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { build } from "../lib/build/build.mts";
import { startHudPreview } from "../lib/dev/ui/preview.mts";
import { lowerUiBranches } from "../lib/compiler/ui/branches.mts";
import { lowerPlayerHuds } from "../lib/compiler/ui/player-hud.mts";
import { createScriptRuntime } from "../sdk/script-runtime.mts";
import { screenHud } from "../sdk/ui/container.mts";
import { layoutHud, resolveHud } from "../sdk/ui/layout.mts";
import { Reveal } from "../examples/shared/reveal.mts";
import { Composition } from "../sdk/ui/composition.mts";
import {
  animate,
  defineHud,
  defineContainerScreen,
  defineScreen,
  Opacity,
  Slot,
  animateAsState,
  rememberAnimation,
  component,
  key,
  Clip,
  Rect,
  tween,
  onChange,
  remember,
} from "../sdk/ui/index.mts";

const root = resolve("examples/winter-hud");

test("one component produces the same native motion in a HUD, a screen and a container", () => {
  const render = () =>
    Reveal(Opacity(0.8, Clip(0.75, Rect("#ffeeaa", 20, 4))), { duration: 8, fromY: 2 });
  const hud = defineHud({ id: "bar", anchor: "center", state: {}, render });
  const screen = defineScreen({ id: "bar", title: "Meter", render });
  const storage = defineContainerScreen({ slots: [Slot(0, 0, 18)], render });
  const expected = resolveHud(layoutHud(hud), {}).draw;
  assert.deepEqual(resolveHud(layoutHud(screenHud(storage)), {}).draw, expected);
  const face = screen.screen.widgets[0].idle;
  assert.deepEqual(
    face.draw.map((d) => ({ ...d, animation: face.animation })),
    expected,
  );
  assert.equal(expected[0].animation?.duration, 8);
  assert.equal(expected[0].clip?.fraction, 0.75);
  assert.equal(expected[0].opacity, 0.8);
  assert.equal(storage.render, undefined);
});

test("live container transitions retarget per block and release their timers", () => {
  const screen = defineContainerScreen({
    slots: [Slot(0, 0, 18)],
    state: { amount: 0 },
    render: ({ amount }) =>
      Opacity(0.5, Clip(animate(amount, { duration: 4 }), Rect("#ffeeaa", 20, 4))),
  });
  const unused = (): never => {
    throw Error("unexpected host call");
  };
  const runtime = createScriptRuntime(unused, unused, unused);
  const timers = new Map<number, () => void>();
  let id = 0;
  runtime.install(
    {
      runInterval(fn: () => void) {
        timers.set(++id, fn);
        return id;
      },
      clearRun(key: number) {
        timers.delete(key);
      },
    } as Parameters<typeof runtime.install>[0],
    unused,
    {} as Parameters<typeof runtime.install>[2],
  );
  const step = () => {
    for (const fn of timers.values()) fn();
  };
  const definition = {
    data: { amount: 0 },
    container: { screen },
    onTick(self: { data: { amount: number } }) {
      self.data.amount = 1 - self.data.amount;
    },
  };
  const { events } = runtime.block(definition);
  function place(x: number) {
    const data = new Map<string, unknown>();
    const block = {
      data,
      typeId: "test:bar",
      position: { x, y: 1, z: 1 },
      dimension: { id: "overworld", getBlock: () => ({ typeId: "test:bar" }) },
    };
    return { update: () => events.onTick({ block }), read: () => data.get("rw_screen_values") };
  }
  const a = place(1),
    b = place(2);
  a.update();
  step();
  step();
  assert.deepEqual(a.read(), ["_150_150+"]);
  b.update();
  a.update();
  step();
  step();
  assert.deepEqual(a.read(), ["_175_150+"]);
  assert.deepEqual(b.read(), ["_150_150+"]);
  step();
  step();
  assert.equal(timers.size, 0);
  b.update();
  runtime.dispose();
  assert.equal(timers.size, 0);
});

test("keyed instances keep their own clock through reordering, interruption and removal", () => {
  const c = new Composition();
  const Bar = component((value: number) =>
    Clip(animateAsState(value, tween(10)), Rect("#bbccdd", 30, 3)),
  );
  const render = (tick: number, entries: [string, number][]) =>
    c.render(tick, () => entries.map(([id, v]) => key(id, () => Bar(v).clip!.fraction)));
  assert.deepEqual(
    render(0, [
      ["a", 1],
      ["b", 0],
    ]),
    [1, 0],
  );
  assert.deepEqual(
    render(1, [
      ["a", 0],
      ["b", 1],
    ]),
    [1, 0],
  );
  assert.deepEqual(
    render(6, [
      ["b", 1],
      ["a", 1],
    ]),
    [0.5, 0.5],
  );
  assert.deepEqual(render(11, [["a", 1]]), [0.75]);
  assert.deepEqual(
    render(20, [
      ["b", 0],
      ["a", 1],
    ]),
    [0, 1],
  );
  assert.equal(c.running, false);
  assert.throws(
    () =>
      render(21, [
        ["a", 1],
        ["a", 0],
      ]),
    /Duplicate UI key/,
  );
  assert.throws(() => remember(() => 0), /while rendering/);
});

test("remembered sequences hold, fade and stop, including when another input changes", () => {
  const c = new Composition();
  const render = (time: number, trigger: number) =>
    c.render(time, () => {
      const flash = rememberAnimation(0);
      onChange(trigger, () =>
        flash
          .snapTo(1)
          .wait(3)
          .thenTo(
            0,
            tween(4, (t) => t * t),
          ),
      );
      return flash.value;
    });
  assert.equal(render(0, 10), 0);
  assert.equal(render(1, 20), 1);
  assert.equal(render(4, 20), 1);
  assert.equal(render(6, 20), 0.75);
  assert.equal(render(8, 20), 0);
  assert.equal(c.running, false);
});

test("compiler splits player reads from visual expressions before evaluating component code", () => {
  const code = lowerPlayerHuds(
    "demo.mts",
    `
    import {definePlayerHud as view,Text} from "@dec-development/rimeweave/ui";
    const panel = view({id:"demo",anchor:"center",render(who){
      const hp=who.health ?? 20;
      const label=Text(who.name);
      return Text(hp);
    }});
  `,
  );
  assert.match(code, /read: .*who.*who\.health/);
  assert.match(code, /const label=Text\(__input/);
  assert.doesNotMatch(code.split("render:")[1], /who\./);
});

test("the compiler keeps script branches lazy and lowers pure component choices to stable slots", () => {
  const text = lowerUiBranches(
    "ui.mts",
    `
    import {component as build,Text} from "@dec-development/rimeweave/ui";
    const badge = build((n:number)=>{
      if(n<4)return Text(n,{color:"#ff0000"});
      return Text(n);
    });
    const effect = build((n:number)=>n===0?Text(handleEmpty()):Text(n));
    const logic = x => x ? Text("a") : Text("b");
  `,
  );
  assert.match(text, /return __rwWhen/);
  assert.ok(text.includes("n===0?Text(handleEmpty"));
  assert.ok(text.includes("x => x ? Text"));
});

test("the preview renders real damage and delayed trail frames independently per viewer", async (t) => {
  const preview = await startHudPreview(root);
  t.after(() => preview.close());
  async function state(tick: number, health: number, session = "first") {
    const response = await fetch(preview.url + "/api/frame", {
      method: "POST",
      body: JSON.stringify({ id: "vitals", state: { health }, tick, session }),
    });
    const frame = await response.json();
    assert.equal(response.status, 200, frame.error);
    const label = frame.draw.find(
      (n: { kind: string; x: number }) => n.kind === "text" && n.x === 72,
    );
    assert.equal(label.color, health <= 5 ? "#ffba89" : "#ffffff");
    const layer = (name: string) =>
      frame.draw.find((n: { texture?: string }) => n.texture?.endsWith("/" + name + ".png"));
    return {
      hp: layer("health").clip.fraction,
      flash: layer("impact").opacity,
      trail: layer("trail").clip.fraction,
      running: !!frame.running,
    };
  }
  await state(0, 16);
  assert.deepEqual(await state(1, 2), { hp: 0.8, flash: 1, trail: 0.8, running: true });
  assert.deepEqual(await state(1, 2, "second"), { hp: 0.1, flash: 0, trail: 0.1, running: false });
  const mid = await state(4, 2);
  assert.ok(Math.abs(mid.hp - (0.8 - 0.7 * Math.sqrt(0.75))) < 1e-6);
  assert.equal(mid.flash, 0.5);
  assert.equal((await state(21, 2)).trail, 0.8);
  assert.deepEqual(await state(27, 2), { hp: 0.1, flash: 0, trail: 0.1, running: false });
});

test("bundled Bedrock HUD reads native players, updates independently and sleeps between changes", async (t) => {
  const [path] = await build(root, "bedrock", false);
  const files = unzipSync(readFileSync(path));
  const ui = strFromU8(files["winter_vitals_RP/ui/hud_screen.json"]);
  assert.match(ui, /#clip_ratio/);
  assert.match(ui, /#alpha/);
  const timers = new Map<number, () => void>();
  const makePlayer = (id: string) => ({
    id,
    name: id,
    typeId: "minecraft:player",
    health: 20,
    xpEarnedAtCurrentLevel: 2,
    totalXpNeededForNextLevel: 10,
    level: 2,
    dimension: { id: "minecraft:overworld" },
    location: { x: 0, y: 0, z: 0 },
    isValid: true,
    getVelocity() {
      return this.location;
    },
    getViewDirection() {
      return this.location;
    },
    getDynamicProperty() {
      return undefined;
    },
    getComponent(name: string) {
      if (name.includes("health")) return { currentValue: this.health, effectiveMax: 20 };
    },
    onScreenDisplay: {
      packets: [] as string[],
      setTitle(packet: string) {
        this.packets.push(packet);
      },
    },
  });
  const a = makePlayer("a"),
    b = makePlayer("b");
  const players = [a, b];
  const globals = globalThis as Record<string, unknown>;
  globals.__rwCompose = {
    world: {
      getAllPlayers: () => players,
      getEntity: (id: string) => players.find((p) => p.id === id),
    },
    system: {
      runInterval(fn: () => void, ticks: number) {
        timers.set(ticks, fn);
        return ticks;
      },
      clearRun(id: number) {
        timers.delete(id);
      },
    },
  };
  t.after(() => {
    delete globals.__rwCompose;
  });
  const url = (source: string) =>
    "data:text/javascript;base64," + Buffer.from(source).toString("base64");
  const native = url(
    "export const {world,system}=globalThis.__rwCompose;export class MolangVariableMap{} export class ItemStack{} export class BlockPermutation{}",
  );
  const script = strFromU8(files["winter_vitals_BP/scripts/main.js"]).replaceAll(
    'from "@minecraft/server"',
    'from "' + native + '"',
  );
  try {
    await import(url(script));
    const step = timers.get(1)!;
    step();
    assert.equal(a.onScreenDisplay.packets.length, 1);
    a.health = 2;
    step();
    step();
    assert.match(a.onScreenDisplay.packets.at(-1)!, /_200/);
    for (let i = 0; i < 29; i++) step();
    assert.equal(b.onScreenDisplay.packets.length, 1);
    assert.ok(a.onScreenDisplay.packets.length >= 12);
    const count = a.onScreenDisplay.packets.length;
    step();
    step();
    step();
    assert.equal(a.onScreenDisplay.packets.length, count);
  } catch (error) {
    throw Error(String(error) + " " + String((error as Error).stack).slice(0, 140));
  }
});
