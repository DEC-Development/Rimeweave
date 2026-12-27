import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { frameworkRoot } from "../../project/paths.mts";
import { normalizeDesign, parseDesign, type Statement, type Issue } from "../../project/design.mts";
import { projectAssets } from "../../project/assets.mts";
import type { Config } from "../../project/types.mts";
import { skill, schemaPath } from "./agent.mts";

export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export class DesignError extends Error {
  issues: Issue[];
  constructor(issues: Issue[]) {
    super(
      issues
        .map((i) => `${i.file}(${i.line},${i.column}): error ${i.code}: ${i.message}`)
        .join("\n"),
    );
    this.issues = issues;
  }
}
function files(root: string, prefix = ""): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .flatMap((item) => {
      const name = prefix + item.name;
      if (item.isDirectory()) return files(join(root, item.name), name + "/");
      return item.isFile() ? [name] : [];
    })
    .sort();
}
export function designInput(c: Config) {
  const statements: Statement[] = [],
    issues: Issue[] = [];
  const sources: Record<string, string> = {};
  const dir = join(c.root, "design");
  for (const path of files(dir).filter((f) => f.endsWith(".md"))) {
    const file = "design/" + path;
    const source = normalizeDesign(readFileSync(join(dir, path), "utf8"));
    sources[file] = digest(source);
    const parsed = parseDesign(file, source);
    statements.push(...parsed.statements);
    issues.push(...parsed.issues);
  }
  if (issues.length) throw new DesignError(issues);
  if (!statements.length) throw Error("请在 design/ 下添加 Markdown 玩法文件（.md）。");
  const assets = projectAssets(c);
  const sdk = join(frameworkRoot, "sdk");
  const modules = files(sdk)
    .filter((f) => f.endsWith(".mts") && !f.includes("-runtime") && !f.endsWith("-plan.mts") && f !== "ui/runtime.mts")
    .map((file) => ({
      file,
      text: "// sdk/" + file + "\n" + readFileSync(join(sdk, file), "utf8"),
    }));
  const contract = modules.map((m) => m.text).join("\n");
  const request = {
    id: c.id,
    targets: c.targets,
    minecraft: c.minecraft,
    assets: assets ? files(assets.root) : [],
  };
  const numbered = statements.map((s, i) => ({ ...s, source: i + 1 }));
  const header = [
    readFileSync(join(skill, "SKILL.md"), "utf8"),
    "JSON Schema",
    readFileSync(schemaPath, "utf8"),
    "SDK 公开契约，runtime.d.mts 对应 @dec-development/rimeweave/runtime，其他模块按名称导入。",
  ];
  const tail = [
    "平台事件支持表",
    readFileSync(join(frameworkRoot, "docs/events.md"), "utf8")
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .join("\n"),
    "本次编译输入",
  ];
  const environment = digest(JSON.stringify([2, header, contract, tail, request]));
  const key = digest(JSON.stringify([environment, sources]));
  function render(ids?: Set<number>, context?: unknown) {
    const selected = numbered.filter((s) => !ids || ids.has(s.source));
    const text = selected.map((s) => s.title + " " + s.section + " " + s.text).join("\n");
    // Keep the common runtime contract. Domain declarations are retrieved for relevant edits.
    const domains: [RegExp, RegExp][] = [
      [/界面|面板|按钮|屏幕|布局|表单|hud|ui|screen|menu/i, /^ui\//],
      [/实体|生物|怪物|模型|动画|entity|mob|spawn/i, /^(entity|object)/],
      [/粒子|特效|particle/i, /^particles/],
      [/装备|物品|道具|武器|盔甲|弹射|合成|配方|item|armor|recipe|weapon/i, /^(item|recipe|object)/],
      [/方块|注册|block/i, /^(block|object|interaction)/],
      [
        /战斗|属性|状态|效果|附魔|伤害|攻击|attack|effect|damage|enchant/i,
        /^(combat|attributes|effects|enchantments)/,
      ],
    ];
    const sdkText = ids
      ? modules
          .filter(
            (m) =>
              /^(runtime\.d|game|events|script|player|index)\.mts$/.test(m.file) ||
              domains.some(([pattern, file]) => pattern.test(text) && file.test(m.file)),
          )
          .map((m) => m.text)
          .join("\n")
      : contract;
    return [
      ...header,
      sdkText,
      ...tail,
      JSON.stringify({ ...request, context, statements: selected }),
    ].join("\n\n");
  }
  return {
    key,
    environment,
    render,
    get prompt() {
      return render();
    },
    statements,
    sources,
  };
}
export type DesignInput = ReturnType<typeof designInput>;
