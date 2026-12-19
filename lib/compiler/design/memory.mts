import ts from "typescript";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DesignInput } from "./input.mts";
import { digest } from "./input.mts";
import type { Statement } from "../../project/design.mts";

type Block = { sources: number[]; code: string; summary: string; dependsOn: number[] };
type Answer = { overview: string; blocks: Block[]; diagnostics: unknown[] };
type Memory = {
  environment: string;
  key: string;
  statements: Statement[];
  answer: Answer;
  references?: number[][];
};

export function memory(input: DesignInput, raw: string): Memory | undefined {
  const answer: Answer = JSON.parse(raw);
  // Legacy full --stdin replies can still be built, but carry no dependency contract.
  if (
    !answer.overview?.trim() ||
    answer.blocks.some((b) => !b.summary?.trim() || !Array.isArray(b.dependsOn))
  )
    return;
  for (const b of answer.blocks) {
    for (const id of b.dependsOn)
      if (!Number.isSafeInteger(id) || !input.statements[id - 1])
        throw Error("编译记忆引用了不存在的依赖。");
  }
  return { environment: input.environment, key: input.key, statements: input.statements, answer };
}

// TypeScript knows which rule actually owns a referenced declaration. Keep these
// edges alongside semantic dependencies so an omitted shared-state edge is safe.
export function references(
  program: ts.Program,
  entry: string,
  spans: { to: number; sources: number[] }[],
) {
  const source = program.getSourceFile(entry)!;
  const checker = program.getTypeChecker();
  const links = spans.map(() => new Set<number>());
  function block(node: ts.Node) {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    return spans.findIndex((s) => line <= s.to);
  }
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) {
      const symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      for (const declaration of symbol?.declarations ?? []) {
        if (
          declaration.getSourceFile() !== source ||
          ts.isImportSpecifier(declaration) ||
          ts.isNamespaceImport(declaration) ||
          ts.isImportClause(declaration)
        )
          continue;
        const owner = block(declaration),
          consumer = block(node);
        if (owner !== consumer && owner >= 0 && consumer >= 0)
          for (const id of spans[owner].sources) links[consumer].add(id);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return links.map((ids) => [...ids]);
}

function sections(statements: Statement[]) {
  const groups = new Map<string, number[]>();
  statements.forEach(({ file, section }, i) => {
    const id = JSON.stringify([file, section]);
    const group = groups.get(id) ?? [];
    group.push(i + 1);
    groups.set(id, group);
  });
  return groups;
}

// Re-number by section identity and ordinal, never by line number or text alone.
function reuse(input: DesignInput, old: Memory) {
  const current = sections(input.statements);
  const mapped = new Map<number, number>();
  const previous = sections(old.statements);
  for (const [name, ids] of previous) {
    const next = current.get(name);
    if (
      next &&
      ids.length === next.length &&
      ids.every((id, i) => {
        const a = old.statements[id - 1],
          b = input.statements[next[i] - 1];
        return a.title === b.title && a.text === b.text;
      })
    )
      ids.forEach((id, i) => mapped.set(id, next[i]));
  }
  // A shared block or a dependency can invalidate another section, transitively.
  const groups = [...previous.values()];
  const blocks = old.answer.blocks.map((b, i) => ({
    ...b,
    dependsOn: [...new Set([...b.dependsOn, ...(old.references?.[i] ?? [])])],
  }));
  for (const { sources } of blocks) groups.push(sources);
  let size;
  do {
    size = mapped.size;
    for (const ids of groups)
      if (ids.some((id) => !mapped.has(id))) for (const id of ids) mapped.delete(id);
    for (const b of blocks)
      if (b.dependsOn.some((id) => !mapped.has(id))) for (const id of b.sources) mapped.delete(id);
  } while (size !== mapped.size);
  const remap = (id: number) => mapped.get(id)!;
  return blocks
    .filter((b) => b.sources.every((id) => mapped.has(id)))
    .map((b) => ({
      ...b,
      sources: b.sources.map(remap),
      dependsOn: b.dependsOn.map(remap),
    }));
}

export function plan(input: DesignInput, dir: string, force = false) {
  const cache = join(dir, input.key + ".json");
  const path = join(dir, "memory.json");
  let old: Memory | undefined;
  if (!force && existsSync(path)) {
    try {
      const data: Memory = JSON.parse(readFileSync(path, "utf8"));
      if (
        data.environment === input.environment &&
        /^[a-f0-9]{64}$/.test(data.key) &&
        JSON.stringify(data.answer) ===
          JSON.stringify(JSON.parse(readFileSync(join(dir, data.key + ".json"), "utf8")))
      )
        old = data;
    } catch {
      /* A missing or truncated snapshot is a cold start. */
    }
  }
  const hit = !force && existsSync(cache);
  const retained = hit || !old ? [] : reuse(input, old);
  const needed = new Set(input.statements.map((_, i) => i + 1));
  for (const b of retained) for (const n of b.sources) needed.delete(n);
  const revision = digest(JSON.stringify([input.key, old?.key, hit, retained]));
  const context = {
    overview: old?.answer.overview,
    retained: retained.map(({ code, ...rest }) => rest),
  };
  const prompt =
    hit || !needed.size ? "" : retained.length ? input.render(needed, context) : input.prompt;
  function merge(raw: string) {
    if (hit) return readFileSync(cache, "utf8");
    if (!retained.length) return raw;
    const reply: Answer = needed.size
      ? JSON.parse(raw)
      : {
          overview:
            retained.length === old!.answer.blocks.length
              ? old!.answer.overview
              : retained.map((b) => b.summary).join(" "),
          blocks: [],
          diagnostics: [],
        };
    if (reply.diagnostics.length) return raw;
    if (reply.blocks.some((b) => b.sources.some((id) => !needed.has(id))))
      throw Error("增量答复试图改写已保留的规则，请重新生成。");
    reply.blocks = [...retained, ...reply.blocks].sort(
      (a, b) => Math.min(...a.sources) - Math.min(...b.sources),
    );
    return JSON.stringify(reply);
  }
  return {
    revision,
    cache,
    hit,
    prompt,
    merge,
    reused: hit ? input.statements.length : input.statements.length - needed.size,
  };
}
