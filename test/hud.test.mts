import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { defineHud, type HudDefinition } from "../sdk/ui/index.mts";
import { layoutHud, resolveHud } from "../sdk/ui/layout.mts";
import { encodeHud, titlePacket, utf8Length } from "../sdk/ui/title-packet.mts";
import { createHudRuntime } from "../sdk/ui/runtime.mts";
import { build } from "../lib/build/build.mts";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { compileHudPreviews, startHudPreview } from "../lib/dev/ui/preview.mts";
import { validateHuds } from "../lib/compiler/ui/validate.mts";
import { bedrockHuds } from "../lib/platforms/bedrock/ui/hud.mts";
import { resources } from "../lib/build/resources.mts";
import type { Files } from "../lib/build/artifacts.mts";

const root = resolve("examples/hud");
test("HUD declarations use common geometry, visibility and fixed UTF-8 packet slots", async () => {
  const hud = (await discoverDeclarations(config(root))).huds[0];
  const layout = layoutHud(hud, { ...hud.state, energy: 20, status: "探索中", warning: true }),
    state = { ...hud.state, energy: 20, status: "探索中", warning: true };
  const frame = resolveHud(layout, state);
  assert.ok(frame.draw.some((n) => n.kind === "text" && n.text === "LOW ENERGY"));
  assert.ok(frame.draw.some((n) => n.kind === "rect" && n.color === "#69c9db" && n.width === 30));
  const wire = encodeHud("winter_hud", layout, state);
  assert.match(wire, /_10r探索中/);
  assert.match(wire, /_x9r20 \/ 100/);
  const different = encodeHud("winter_hud", layoutHud(hud, { ...state, status: "Ready" }), {
    ...state,
    status: "Ready",
  });
  assert.equal(utf8Length(wire), utf8Length(different));
  assert.throws(
    () =>
      encodeHud(
        "winter_hud",
        layoutHud(hud, { ...state, status: "x".repeat(titlePacket.textBytes + 1) }),
        {
          ...state,
          status: "x".repeat(titlePacket.textBytes + 1),
        },
      ),
    /byte/,
  );
  assert.throws(
    () =>
      encodeHud(
        "winter_hud",
        {
          ...layout,
          primitives: Array.from({ length: 6 }, () => layout.primitives).flat(),
        },
        state,
      ),
    /1024 UTF-8 bytes/,
  );
  const broken = {
    ...hud,
    render: undefined,
    root: { ...hud.render!(hud.state), width: 1 },
  } as HudDefinition;
  assert.throws(() => validateHuds(config(root), [broken]), /overflow/);
});

test("HUD runtime sends only changed frames, refreshes Bedrock, hides and releases disconnected players", async () => {
  const hud = (await discoverDeclarations(config(root))).huds[0];
  let timer: (() => void) | undefined,
    online = [{ id: "p" }],
    cleared = 0;
  const packets: { id: string; frame: unknown; wire?: string }[] = [];
  const runtime = createHudRuntime(
    "winter_hud",
    {
      runInterval(fn, ticks) {
        assert.equal(ticks, 20);
        timer = fn;
        return 1;
      },
      clearRun() {
        cleared++;
        timer = undefined;
      },
    },
    {
      refresh: true,
      players: () => online,
      send(id, frame, wire) {
        packets.push({ id, frame, wire });
      },
    },
  );
  runtime.show(online[0], hud);
  runtime.update(online[0], hud, { energy: 72 });
  assert.equal(packets.length, 1);
  runtime.update(online[0], hud, { energy: 10, warning: true });
  assert.equal(packets.length, 2);
  timer!();
  assert.equal(packets.length, 3);
  runtime.hide(online[0]);
  assert.equal(packets.at(-1)?.wire, "rw:winter_hud:hide");
  assert.equal(cleared, 1);
  runtime.show(online[0], hud);
  online = [];
  timer!();
  assert.equal(cleared, 2);
});

test("Bedrock generated HUD injects native title bindings and real bundled TS sends state", async () => {
  const [artifact] = await build(root, "bedrock", false);
  const files = unzipSync(readFileSync(artifact));
  const ui = JSON.parse(strFromU8(files["winter_hud_RP/ui/hud_screen.json"]));
  assert.equal(ui.namespace, "hud");
  assert.deepEqual(Object.keys(ui).sort(), ["hud_title_text", "namespace", "root_panel", "rw_winter_hud_expedition_part_5_alpha"]);
  assert.equal(ui.rw_winter_hud_expedition_part_5_alpha.duration, 0.3);
  assert.equal(ui.root_panel.modifications[0].operation, "insert_front");
  assert.equal(ui.hud_title_text.modifications[0].array_name, "bindings");
  assert.equal(ui.hud_title_text.modifications[0].value[1].source_property_name, "(not ((%.3s * #text) = 'rw:'))");
  const defs = JSON.parse(strFromU8(files["winter_hud_RP/ui/_ui_defs.json"]));
  assert.ok(defs.ui_defs.includes("ui/hud_screen.json"));
  const custom = ui.root_panel.modifications[0].value[0].rimeweave_winter_hud_expedition;
  assert.equal(custom.anchor_to, "top_right");
  assert.equal(custom.bindings[0].binding_name, "#hud_title_text_string");
  assert.match(JSON.stringify(custom), /%.\d+s \* #text/);
  const numericLabel = custom.controls[4].node_4.controls[0].label;
  assert.equal(numericLabel.text_alignment, "right");
  assert.equal(numericLabel.anchor_from, "right_middle");
  assert.match(numericLabel.bindings.at(-1).source_property_name, /'§' \+/);
  assert.ok(files["winter_hud_RP/textures/rimeweave/hud/winter_hud/69c9db.png"]);
  const timers: (() => void)[] = [],
    packets: string[] = [];
  const player = {
    id: "p",
    typeId: "minecraft:player",
    name: "Alex",
    onScreenDisplay: {
      setTitle(wire: string, options: unknown) {
        assert.deepEqual(options, { fadeInDuration: 0, stayDuration: 40, fadeOutDuration: 0 });
        packets.push(wire);
      },
    },
  };
  const mock = {
    world: { getAllPlayers: () => [player] },
    system: {
      runInterval(fn: () => void) {
        timers.push(fn);
        return timers.length;
      },
      clearRun() {},
    },
  };
  (globalThis as Record<string, unknown>).__rwHudMock = mock;
  try {
    const native =
      "data:text/javascript;base64," +
      Buffer.from(
        "export const world=globalThis.__rwHudMock.world;export const system=globalThis.__rwHudMock.system;export class MolangVariableMap {} export class ItemStack {} export class BlockPermutation {}",
      ).toString("base64");
    const script = strFromU8(files["winter_hud_BP/scripts/main.js"]).replaceAll(
      'from "@minecraft/server"',
      'from "' + native + '"',
    );
    await import("data:text/javascript;base64," + Buffer.from(script).toString("base64"));
    timers[0]();
    timers[0]();
    assert.equal(packets.length, 2);
    assert.match(packets[0], /^rw:winter_hud:expedition\|/);
    assert.notEqual(packets[0], packets[1]);
  } finally {
    delete (globalThis as Record<string, unknown>).__rwHudMock;
  }
});

test("Bedrock HUD injection composes with authored UI modifications and definitions", async () => {
  const project = mkdtempSync(join(resolve("test"), "hud-assets-"));
  try {
    const c = { ...config(root), root: project };
    const huds = (await discoverDeclarations(config(root))).huds;
    const rp = c.id + "_RP";
    const files: Files = { [c.id + "_BP/manifest.json"]: JSON.stringify({}) };
    bedrockHuds(c, huds, files, rp);
    const assets = join(project, "assets/ui");
    mkdirSync(assets, { recursive: true });
    const authored = {
      array_name: "controls",
      operation: "insert_back",
      value: [{ "custom@custom.panel": {} }],
    };
    writeFileSync(
      join(assets, "hud_screen.json"),
      JSON.stringify({
        namespace: "hud",
        root_panel: { modifications: [authored] },
        hud_actionbar_text: { alpha: 0.5 },
        other_control: { type: "panel" },
      }),
    );
    writeFileSync(join(assets, "_ui_defs.json"), JSON.stringify({ ui_defs: ["ui/custom.json"] }));
    writeFileSync(
      join(assets, "custom.json"),
      JSON.stringify({ namespace: "custom", panel: { type: "panel" } }),
    );
    resources(c, "bedrock", files);
    const merged = JSON.parse(String(files[rp + "/ui/hud_screen.json"]));
    assert.deepEqual(merged.root_panel.modifications[0], authored);
    assert.equal(merged.root_panel.modifications.length, 2);
    assert.equal(merged.hud_title_text.modifications[0].array_name, "bindings");
    assert.equal(merged.hud_actionbar_text.alpha, 0.5);
    assert.equal(merged.hud_actionbar_text.type, undefined);
    assert.deepEqual(merged.other_control, { type: "panel" });
    assert.deepEqual(JSON.parse(String(files[rp + "/ui/_ui_defs.json"])).ui_defs, [
      "ui/custom.json",
      "ui/hud_screen.json",
    ]);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("Preview discovers a HUD even outside the game entry, hot compiles changes and preserves last valid preview", async () => {
  const project = mkdtempSync(join(resolve("test"), "hud-preview-"));
  mkdirSync(join(project, "src"));
  writeFileSync(
    join(project, "rimeweave.json"),
    JSON.stringify({
      id: "preview_test",
      name: "Preview",
      version: "1.0.0",
      mode: "runtime",
      entry: "src/main.mts",
      targets: ["bedrock"],
    }),
  );
  writeFileSync(join(project, "src", "main.mts"), "export {};\n");
  const path = join(project, "src", "standalone.mts");
  const source = readFileSync(join(root, "src", "overlay.mts"), "utf8")
    .replace("../../shared/reveal.mts", "../reveal.mts");
  const sharedPath = join(project, "reveal.mts");
  const shared = readFileSync(resolve("examples/shared/reveal.mts"), "utf8");
  writeFileSync(sharedPath, shared);
  writeFileSync(path, source);
  writeFileSync(
    join(project, "src", "component.mts"),
    `import { Preview, Text } from "@dec-development/rimeweave/ui";\nconst ComponentPreview = Preview((state = { score: 10 }) => Text(String(state.score)));\nfunction Score(state = { score: 20 }) { return ComponentPreview(state); }\nconst NamedPreview = Preview(Score);`,
  );
  const service = await startHudPreview(project);
  async function state() {
    return (await (await fetch(service.url + "/api/previews")).json()) as {
      revision: number;
      error: string;
      previews: { id: string; state: Record<string, unknown> }[];
    };
  }
  async function until(predicate: (s: Awaited<ReturnType<typeof state>>) => boolean) {
    for (let i = 0; i < 60; i++) {
      const current = await state();
      if (predicate(current)) return current;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw Error("Preview did not hot compile");
  }
  try {
    const first = await state();
    assert.equal(first.previews.find((p) => p.id === "expedition")?.state.energy, 72);
    assert.equal(first.previews.find((p) => p.id === "component_preview")?.state.score, 10);
    assert.equal(first.previews.find((p) => p.id === "named_preview")?.state.score, 20);
    const frame = await (
      await fetch(service.url + "/api/frame", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "expedition", state: { energy: 10, warning: true } }),
      })
    ).json();
    assert.ok(
      frame.draw.some(
        (n: { kind: string; text?: string }) => n.kind === "text" && n.text === "LOW ENERGY",
      ),
    );
    writeFileSync(sharedPath, shared.replace("duration = 6", "duration = 11"));
    await until(s => s.revision > first.revision && !s.error);
    const changed = await (await fetch(service.url + "/api/frame", {
      method: "POST",
      body: JSON.stringify({ id: "expedition", state: {} }),
    })).json();
    assert.ok(changed.draw.some((n: { animation?: { duration: number } }) => n.animation?.duration === 11));
    writeFileSync(path, source.replace("energy: 72", "energy: 32"));
    const next = await until(
      (s) =>
        s.revision > first.revision &&
        s.previews.find((p) => p.id === "expedition")?.state.energy === 32,
    );
    writeFileSync(path, source + "\nconst = ;");
    const invalid = await until((s) => s.revision > next.revision && !!s.error);
    assert.equal(invalid.previews.find((p) => p.id === "expedition")?.state.energy, 32);
  } finally {
    await service.close();
    rmSync(project, { recursive: true, force: true });
  }
});

test("NetEase rules compile same HUD packet and Python host API", async () => {
  const [artifact] = await build(resolve("examples/ui-data"), "netease", false);
  const files = unzipSync(readFileSync(artifact));
  assert.ok(files["resource_pack/ui/hud_screen.json"]);
  const python = Object.entries(files).find(([path]) => path.endsWith("/hud.py"))!;
  assert.match(strFromU8(python[1]), /class HudController/);
  const commands = Object.entries(files)
    .filter(([path]) => path.endsWith(".mcfunction"))
    .map(([, bytes]) => strFromU8(bytes))
    .join("\n");
  assert.match(
    commands,
    /titleraw @s times 0 40 0\ntitleraw @s title.*rw:winter_ui_data:expedition/,
  );
  const c = config(resolve("examples/ui-data"));
  const hud = (await discoverDeclarations(c)).huds[0];
  const state = { energy: 72, status: "Expedition", warning: false };
  const data = JSON.parse(commands.match(/titleraw @s title (\{[^\r\n]+\})/)![1]);
  assert.equal(data.rawtext[0].text, encodeHud(c.id, layoutHud(hud, state), state));
});
