import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { config } from "../lib/project/config.mts";
import { withDesign } from "../lib/compiler/design/compile.mts";
import { designInput } from "../lib/compiler/design/input.mts";
import { plan } from "../lib/compiler/design/memory.mts";

test("section memory invalidates transitive consumers, protects unchanged code and remaps origins", async (t) => {
  const root = mkdtempSync(resolve("test", "design-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, ".rimeweave/design");
  mkdirSync(join(root, "design"));
  writeFileSync(
    join(root, "rimeweave.json"),
    JSON.stringify({
      id: "ice",
      name: "Ice",
      version: "1.0.0",
      mode: "runtime",
      entry: "design",
      targets: ["bedrock"],
    }),
  );
  writeFileSync(join(root, "tsconfig.json"), '{"extends":"../../examples/rules/tsconfig.json"}');
  const file = join(root, "design/ice.md");
  const source = "# 雪\n## A\n预警\n## B\n计时\n## C\n复位\n## D\n独立的欢迎原文";
  writeFileSync(file, source);
  const c = config(root);
  const block = (id: number, dependsOn: number[] = []) => ({
    sources: [id],
    dependsOn,
    summary: "摘要" + id,
    code: 'import {world} from "@dec-development/rimeweave/runtime";\nvoid world;',
  });
  const answer = (blocks: ReturnType<typeof block>[]) =>
    JSON.stringify({ overview: "整个雪原的预警系统", blocks, diagnostics: [] });
  const generate = (response: string, revision?: string) =>
    withDesign(c, async (p) => p.entry, { response, revision });
  const task = () => plan(designInput(c), dir);
  await generate(
    answer([
      { ...block(1), code: "const period=100;" },
      { ...block(2), code: "void period;" },
      block(3, [2]),
      block(4),
    ]),
  );
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "memory.json"), "utf8")).references[1], [1]);
  assert.equal(task().prompt, "");
  writeFileSync(file, source.replace("预警", "发出预警\n再预警一次"));
  const delta = task();
  const data = JSON.parse(delta.prompt.split("\n").at(-1)!);
  assert.deepEqual(
    data.statements.map((s: { source: number }) => s.source),
    [1, 2, 3, 4],
  );
  assert.deepEqual(data.context.retained[0].sources, [5]);
  assert.match(data.context.overview, /雪原/);
  assert.ok(delta.prompt.length < designInput(c).prompt.length / 2);
  assert.doesNotMatch(delta.prompt, /独立的欢迎原文|void world/);
  await assert.rejects(generate(answer([block(5)]), delta.revision), /保留/);
  await assert.rejects(
    generate(
      JSON.stringify({ blocks: [], diagnostics: [{ source: 5, message: "冲突" }] }),
      delta.revision,
    ),
    /ice.md\(10,1\)/,
  );
  assert.equal(task().revision, delta.revision);
  const entry = await generate(answer([block(1), block(2), block(3), block(4)]), delta.revision);
  assert.equal(readFileSync(entry, "utf8").match(/import /g)?.length, 1);
  await assert.rejects(generate(answer([]), delta.revision), /过期/);
  writeFileSync(file, "# 雪\n\n## D\n独立的欢迎原文");
  assert.equal(task().prompt, "");
  const next = await withDesign(c, async (p) => p.entry);
  assert.equal(readFileSync(next, "utf8").match(/void world/g)?.length, 1);
  assert.equal(JSON.parse(readFileSync(next + ".map.json", "utf8")).statements[0].line, 4);
  assert.ok(plan(designInput(c), dir, true).prompt);
});
