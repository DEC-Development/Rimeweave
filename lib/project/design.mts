/** Source positions are one-based UTF-16 offsets, end exclusive. Shared with VS Code. */
export type Span = { file: string; line: number; column: number; end: number };
export type Issue = Span & { message: string; code: string };
export type Statement = Span & { title: string; section: string; text: string };
export const designEntry = "design";

export function normalizeDesign(text: string) {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

export function parseDesign(file: string, source: string) {
  const statements: Statement[] = [];
  const issues: Issue[] = [];
  const sections = new Set<string>();
  let title = "",
    section = "";
  let empty: Span | undefined;
  function finish() {
    if (empty)
      issues.push({
        ...empty,
        code: "RW103",
        message: "这一节还没有玩法描述。请写明触发条件和结果。",
      });
    empty = undefined;
  }
  for (const [index, raw] of source.split(/\r\n?|\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const text = line.replace(/^[-*+] +/, "").trim();
    const span = {
      file,
      line: index + 1,
      column: raw.indexOf(text) + 1,
      end: raw.trimEnd().length + 1,
    };
    const error = (message: string) => issues.push({ ...span, code: "RW101", message });
    if (/^#\s+\S/.test(line)) {
      if (title) error("每份设计只写一个一级标题。请用 ## 划分玩法。");
      else title = line.slice(1).trim();
    } else if (/^##\s+\S/.test(line)) {
      finish();
      section = line.slice(2).trim();
      if (!title) error("请先用 # 写下设计标题。");
      if (sections.has(section)) error("本文件已有同名玩法，请合并描述或更换标题。");
      sections.add(section);
      empty = span;
    } else if (/^(#|```|~~~)|^[-*+]$/.test(line)) {
      error("请使用 # 标题、## 玩法和自然语言正文，每行一条描述。");
    } else if (!section) {
      error("请在正文前用 ## 写下玩法名称。");
    } else {
      empty = undefined;
      statements.push({ ...span, title, section, text });
    }
  }
  finish();
  if (!statements.length && !issues.length)
    issues.push({
      file,
      line: 1,
      column: 1,
      end: 2,
      code: "RW102",
      message: "请用 # 标题和 ## 玩法开始，下一行描述具体行为。",
    });
  return { statements, issues };
}
