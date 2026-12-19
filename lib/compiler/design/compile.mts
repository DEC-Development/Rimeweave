import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import ts from "typescript";
import { typeDiagnostics } from "../../project/check.mts";
import { config } from "../../project/config.mts";
import { designEntry } from "../../project/design.mts";
import type { Config } from "../../project/types.mts";
import { invokeAgent } from "./agent.mts";
import { designInput, DesignError, digest } from "./input.mts";
import { memory, plan, references } from "./memory.mts";
import { decode } from "./output.mts";

type Options = { agent?: string; force?: boolean; response?: string; revision?: string };
function publish(path: string, text: string) {
  const tmp = path + "." + randomUUID() + ".tmp";
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}
export function isDesign(c: Config) {
  return c.entry === resolve(c.root, designEntry);
}
export async function withDesign<T>(
  c: Config,
  run: (prepared: Config) => Promise<T>,
  options: Options = {},
) {
  if (!isDesign(c)) return run(c);
  const dir = join(c.root, ".rimeweave", "design");
  mkdirSync(dir, { recursive: true });
  let sources: Record<string, string> = {};
  const report = (error?: DesignError) =>
    publish(
      join(dir, "diagnostics.json"),
      JSON.stringify({ sources, issues: error?.issues ?? [] }),
    );
  try {
    const snapshot = () => {
      const project = config(c.root);
      if (!isDesign(project)) throw Error("玩法入口已更改，请重新编译。");
      return designInput({ ...project, targets: [...new Set([...project.targets, ...c.targets])] });
    };
    const input = snapshot();
    sources = input.sources;
    const full = options.response !== undefined && !options.revision;
    const task = plan(input, dir, options.force || full);
    const { cache, hit } = task;
    if (options.revision && task.revision !== options.revision)
      throw Error("编译请求已过期，请重新获取设计。");
    if (task.prompt && options.response === undefined && process.env.RIMEWEAVE_CACHE_ONLY === "1")
      throw Error("需要编译新的规则，请先用 request 获取增量任务并 apply。");
    const preference = join(dir, "agent");
    const agent =
      options.agent ??
      process.env.RIMEWEAVE_AGENT ??
      (existsSync(preference) ? readFileSync(preference, "utf8").trim() : undefined);
    const raw = task.merge(
      options.response ?? (task.prompt ? await invokeAgent(task.prompt, agent) : ""),
    );
    if (!hit && snapshot().key !== input.key) throw Error("生成期间设计发生了变化，请重新编译。");
    const output = decode(input, raw);
    const entry = join(dir, digest(input.key + raw) + ".mts");
    if (!existsSync(entry) || readFileSync(entry, "utf8") !== output.code)
      publish(entry, output.code);
    const state = memory(input, raw);
    const diagnostics = typeDiagnostics(c.root, entry, (program) => {
      if (state) state.references = references(program, entry, output.spans);
    });
    const problems = diagnostics.flatMap((d) => {
      const message = ts.flattenDiagnosticMessageText(d.messageText, " ");
      if (!d.file || resolve(d.file.fileName) !== entry || d.start === undefined)
        throw Error(message);
      const line = d.file.getLineAndCharacterOfPosition(d.start).line + 1;
      const property = message.match(/Property '([^']+)' does not exist/);
      const reason = property
        ? "当前游戏接口没有提供“" + property[1] + "”这一操作或属性。"
        : d.code === 2322 || d.code === 2345
          ? "生成的参数与游戏接口要求的值类型不符。"
          : "生成的脚本未通过游戏接口检查。";
      return output.at(line, reason + "请核对需求或重新生成。 (TS" + d.code + ")");
    });
    if (problems.length) throw new DesignError(problems);
    // Only publish an answer after validation. Failed generations keep the previous cache.
    if (!hit) publish(cache, raw);
    if (state) publish(join(dir, "memory.json"), JSON.stringify(state, null, 2));
    publish(
      entry + ".map.json",
      JSON.stringify(
        { key: input.key, statements: input.statements, spans: output.spans },
        null,
        2,
      ),
    );
    console.log(
      (hit ? "复用设计缓存 " : "设计编译完成 ") +
        entry +
        " · 复用 " +
        task.reused +
        "/" +
        input.statements.length +
        " 条",
    );
    let result: T;
    try {
      result = await run({ ...c, entry });
    } catch (error) {
      if (!(error instanceof Error) || error instanceof DesignError) throw error;
      const message = error.message;
      // Link validation errors only when the compiler identifies a declaration or resource.
      const matches = output.code.split("\n").flatMap((line, i) => {
        const fields = line.matchAll(/(?:id|texture|geometry)\s*:\s*["']([a-z0-9_./:-]+)["']/gi);
        return [...fields].some((m) => message.includes(m[1]))
          ? output.at(i + 1, "这条玩法的声明或资源未通过目标平台检查。" + message, "RW401")
          : [];
      });
      if (matches.length) throw new DesignError(matches);
      throw error;
    }
    report();
    return result;
  } catch (error) {
    report(error instanceof DesignError ? error : undefined);
    throw error;
  }
}
