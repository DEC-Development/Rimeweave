import ts from "typescript";
import type { Issue, Statement } from "../../project/design.mts";
import { DesignError, type DesignInput } from "./input.mts";

function issue(s: Statement, code: string, message: string): Issue {
  const { file, line, column, end } = s;
  return { file, line, column, end, code, message };
}

type Chunk = { sources: number[]; code: string };
type Reply = { blocks: Chunk[]; diagnostics: { source: number; message: string }[] };

// Every cached fragment owns its imports so removing the first section cannot
// strand a later one. Leave incompatible bindings for TypeScript to diagnose.
function imports(fragment: string, seen: Set<string>) {
  const source = ts.createSourceFile("chunk.mts", fragment, ts.ScriptTarget.Latest, true);
  for (const node of [...source.statements].reverse()) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const moduleName = node.moduleSpecifier.text;
    const clause = node.importClause;
    if (!clause || clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings))
      continue;
    const names = clause.namedBindings.elements.filter((spec) => {
      const key = JSON.stringify([
        moduleName,
        clause.isTypeOnly || spec.isTypeOnly,
        spec.propertyName?.text,
        spec.name.text,
      ]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const replacement = names.length
      ? "import " +
        (clause.isTypeOnly ? "type " : "") +
        "{ " +
        names.map((n) => n.getText(source)).join(", ") +
        " } from " +
        node.moduleSpecifier.getText(source) +
        ";"
      : "";
    fragment = fragment.slice(0, node.getStart()) + replacement + fragment.slice(node.end);
  }
  return fragment;
}

export function decode(input: DesignInput, raw: string) {
  let reply: Reply;
  try {
    reply = JSON.parse(raw);
  } catch {
    throw Error("Agent 返回的内容不是有效 JSON。");
  }
  if (!Array.isArray(reply?.blocks) || !Array.isArray(reply.diagnostics))
    throw Error("Agent 返回值缺少 blocks 或 diagnostics。");
  function lookup(id: number) {
    if (!Number.isSafeInteger(id) || !input.statements[id - 1])
      throw Error("Agent 引用了不存在的描述编号。");
    return input.statements[id - 1];
  }
  if (reply.diagnostics.length) {
    throw new DesignError(
      reply.diagnostics.map((error) => {
        if (typeof error?.message !== "string" || !error.message.trim())
          throw Error("Agent 诊断缺少原因。");
        return issue(lookup(error.source), "RW201", error.message.trim().replace(/\s+/g, " "));
      }),
    );
  }
  const spans: { from: number; to: number; sources: number[] }[] = [];
  const seen = new Set<string>();
  const covered = new Set<number>();
  let code = "",
    line = 1;
  for (const block of reply.blocks) {
    if (
      !Array.isArray(block?.sources) ||
      !block.sources.length ||
      typeof block.code !== "string" ||
      !block.code.trim()
    )
      throw Error("每段生成代码必须关联至少一条需求，且代码不能为空。");
    for (const id of block.sources) {
      lookup(id);
      covered.add(id);
    }
    const fragment = imports(block.code, seen)
      .trim()
      .replace(/\r\n?|\u2028|\u2029/g, "\n");
    const to = line + fragment.split("\n").length - 1;
    spans.push({ from: line, to, sources: block.sources });
    code += fragment + "\n";
    line = to + 1;
  }
  const missing = input.statements.flatMap((s, i) =>
    covered.has(i + 1)
      ? []
      : [issue(s, "RW202", "Agent 遗漏了这条需求。请重新生成，或将其拆成明确的条件和结果。")],
  );
  if (missing.length) throw new DesignError(missing);
  function at(line: number, message: string, id = "RW301") {
    const span = spans.find((s) => line <= s.to) ?? spans.at(-1)!;
    return span.sources.map((n) => issue(lookup(n), id, message));
  }
  // Check import boundaries before passing generated text to the project's bundler.
  const source = ts.createSourceFile("main.mts", code, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    const fail = () => {
      throw new DesignError(
        at(
          source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
          "这条描述生成了游戏 SDK 以外的调用。请使用框架提供的游戏行为，或重新生成。",
          "RW302",
        ),
      );
    };
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (
        spec &&
        (!ts.isStringLiteral(spec) || !/^@dec-development\/rimeweave\/[a-z]+$/.test(spec.text))
      )
        fail();
    }
    if (
      ts.isImportEqualsDeclaration(node) ||
      node.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node) &&
        ["require", "process", "eval", "Function", "globalThis", "fetch"].includes(node.text))
    )
      fail();
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (/\/\/[^\n]*@ts-(?:ignore|nocheck|expect-error)|\/\/\/\s*<reference/.test(code))
    throw new DesignError(at(1, "生成结果尝试绕过类型检查，请重新生成。", "RW302"));
  return { code, spans, at };
}
