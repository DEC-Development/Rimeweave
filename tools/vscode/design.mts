import * as vscode from "vscode";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { agentChoice, availableAgents, agents } from "../../lib/project/agents.mts";
function preference(root: string) {
  return join(root, ".rimeweave", "design", "agent");
}

export function designAgent(root: string) {
  let selected: ReturnType<typeof agentChoice> = "auto";
  const file = preference(root);
  if (existsSync(file)) selected = agentChoice(readFileSync(file, "utf8").trim());
  const available = availableAgents();
  return { selected, available };
}
export function selectAgent(root: string, value: string) {
  const name = agentChoice(value);
  const path = preference(root);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, name);
}
export async function pickAgent(root: string) {
  const { available } = designAgent(root);
  const picked = await vscode.window.showQuickPick(
    [
      { label: "自动选择", id: "auto" },
      ...Object.entries(agents).map(([id, label]) => ({
        id,
        label,
        description: available.some((name) => name === id) ? "已检测到" : "未检测到",
      })),
    ],
    { title: "选择 Markdown 编译 Agent" },
  );
  if (picked) selectAgent(root, picked.id);
}
