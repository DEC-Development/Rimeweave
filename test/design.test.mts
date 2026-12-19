import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { config } from "../lib/project/config.mts";
import { parseDesign } from "../lib/project/design.mts";
import { designInput, DesignError } from "../lib/compiler/design/input.mts";
import { decode } from "../lib/compiler/design/output.mts";
import { withDesign } from "../lib/compiler/design/compile.mts";
import { build } from "../lib/build/build.mts";

test("Markdown positions survive CRLF, list markers, Unicode and empty sections", () => {
  const { statements, issues } = parseDesign(
    "design/a.md",
    "# 雪原\r\n## 出发\r\n  - 🎿 滑行\r\n## 终点",
  );
  assert.deepEqual([statements[0].line, statements[0].column, statements[0].end], [3, 5, 10]);
  assert.equal(issues[0].line, 4);
  assert.equal(issues[0].code, "RW103");
  assert.equal(parseDesign("a.md", "# 雪\n说明").issues[0].line, 2);
});

test("design responses must cover the whole project and refer to real sources", () => {
  const input = designInput(config(resolve("examples/design")));
  assert.equal(input.statements.at(-1)?.file, "design/visitors.md");
  const reply = (sources: number[], code: string) =>
    JSON.stringify({ blocks: [{ sources, code }], diagnostics: [] });
  assert.throws(() => decode(input, reply([999], "export {};")), /不存在/);
  assert.throws(() => decode(input, reply([1], "export {};")), /遗漏/);
  assert.throws(
    () =>
      decode(
        input,
        reply(
          input.statements.map((_, i) => i + 1),
          'import "node:fs";',
        ),
      ),
    /RW302/,
  );
  assert.throws(
    () =>
      decode(input, JSON.stringify({ blocks: [], diagnostics: [{ source: 3, message: "冲突" }] })),
    /station.md\(10,1\): error RW201/,
  );
});

test("Markdown builds from validated cache and maps type errors without replacing a good package", async () => {
  const root = mkdtempSync(resolve("test", "design-"));
  try {
    mkdirSync(join(root, "design"));
    writeFileSync(
      join(root, "rimeweave.json"),
      JSON.stringify({
        name: "Ice",
        version: "1.0.0",
        id: "ice",
        mode: "runtime",
        entry: "design",
        targets: ["bedrock"],
      }),
    );
    writeFileSync(
      join(root, "tsconfig.json"),
      JSON.stringify({ extends: "../../examples/rules/tsconfig.json" }),
    );
    const path = join(root, "design", "a.md");
    writeFileSync(path, "# 雪原\n## 计时\n每过 20 tick 通知全服。\n- 消息内容为 Snow。");
    const c = config(root);
    const response = (action: string) =>
      JSON.stringify({
        blocks: [
          {
            sources: [1],
            code: 'import {system,world} from "@dec-development/rimeweave/runtime";',
          },
          { sources: [2], code: "system.runInterval(()=>world." + action + '("Snow"),20);' },
        ],
        diagnostics: [],
      });
    const prepare = async (action: string) =>
      withDesign(c, async (cfg) => cfg.entry, { response: response(action) });
    const entry = await prepare("sendMessage");
    assert.ok(readFileSync(entry, "utf8").includes("Snow"));
    const [pack] = await build(root);
    const original = readFileSync(pack);
    assert.match(strFromU8(unzipSync(original)["ice_BP/scripts/main.js"]), /Snow/);
    await assert.rejects(
      prepare("unknownAction"),
      (e: unknown) =>
        e instanceof DesignError && e.issues[0].line === 4 && e.issues[0].column === 3,
    );
    const report = JSON.parse(
      readFileSync(join(root, ".rimeweave/design/diagnostics.json"), "utf8"),
    );
    assert.equal(report.issues[0].code, "RW301");
    assert.deepEqual(readFileSync(pack), original);
    assert.equal(await withDesign(c, async (project) => project.entry), entry);
    const old = designInput(c).key;
    writeFileSync(path, "# 新的设计\n## 新规则\n每 10 tick 广播下雪了。");
    assert.notEqual(designInput(c).key, old);
    writeFileSync(path, "# 新的设计\n## 空规则");
    await assert.rejects(build(root), /RW103/);
    assert.deepEqual(readFileSync(pack), original);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
