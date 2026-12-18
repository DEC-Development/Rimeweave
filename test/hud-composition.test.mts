import { defineHud, Column, Row, Text, List, When } from "../sdk/ui/index.mts";
import { layoutHud, resolveHud, hudGeometrySignature, mergeHudState } from "../sdk/ui/layout.mts";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { resolve } from "node:path";
import { stripPreviewFunctions } from "../lib/project/preview-syntax.mts";

test("composable HUD uses ordinary TS calculations, nested data and fixed conditional/list slots", () => {
  const ui = defineHud({
    id: "stats",
    anchor: "top_left",
    state: { stats: { health: 10, max: 20 }, effects: ["Frost"] as string[] },
    render(state) {
      const percentage = Math.round((state.stats.health / state.stats.max) * 100);
      return Column([
        Text(`${percentage}%`, { width: 80 }),
        When(percentage < 30, Text("Low", { width: 80 }), Text("OK", { width: 80 })),
        List(state.effects, 3, (item) => Row([Text(item ?? "", { width: 80 })])),
      ]);
    },
  });
  const state = mergeHudState(ui as never, ui.state, {
    stats: { health: 4, max: 20 },
    effects: ["Frost", "Fire"],
  });
  const first = layoutHud(ui as never),
    next = layoutHud(ui as never, state);
  assert.equal(hudGeometrySignature(first), hudGeometrySignature(next));
  const frame = resolveHud(next, state);
  assert.deepEqual(
    frame.draw.filter((node) => node.kind === "text").map((node) => node.text),
    ["20%", "Low", "Frost", "Fire"],
  );
});

test("function preview annotation preserves TypeScript checking and diagnostic positions", () => {
  const path = resolve("examples/hud/src/overlay.mts");
  const source =
    'import { Preview, Text } from "@dec-development/rimeweave/ui";\n@Preview\nfunction Broken() { const bad: number = "string"; return Text(bad); }';
  const transformed = stripPreviewFunctions(ts, path, source, true);
  assert.equal(transformed.length, source.length);
  const options = {
    module: ts.ModuleKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    allowImportingTsExtensions: true,
  };
  const host = ts.createCompilerHost(options);
  const read = host.readFile.bind(host);
  host.readFile = (file) => (resolve(file) === path ? transformed : read(file));
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([path], options, host));
  assert.equal(
    diagnostics.some((diagnostic) => diagnostic.code === 1206),
    false,
  );
  const error = diagnostics.find((diagnostic) => diagnostic.code === 2322);
  assert.ok(error);
  assert.equal(error.start, source.indexOf("bad"));
  const unrelated = "@Unrelated\nfunction Component() {}";
  assert.equal(stripPreviewFunctions(ts, path, unrelated), unrelated);
});
