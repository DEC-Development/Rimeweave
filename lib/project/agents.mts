import { accessSync, constants, existsSync, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

export const agents = { codex: "Codex CLI", claude: "Claude Code" };
export type Agent = keyof typeof agents;
export function agentChoice(value = "auto"): Agent | "auto" {
  if (value === "auto" || value === "codex" || value === "claude") return value;
  throw Error("请选择 auto、codex 或 claude。");
}

/** Resolve binaries directly. Windows npm shims are not executables; use their JS entry. */
export function findAgent(name: Agent) {
  for (const raw of (process.env.PATH ?? "").split(delimiter)) {
    const dir = raw.replace(/^"|"$/g, "");
    if (!isAbsolute(dir)) continue;
    const native = join(dir, name + (process.platform === "win32" ? ".exe" : ""));
    try {
      accessSync(native, constants.X_OK);
      if (statSync(native).isFile()) return { command: native, args: [] as string[] };
    } catch {
      /* Continue the PATH search. */
    }
    if (process.platform === "win32") {
      const js = join(
        dir,
        "node_modules",
        name === "codex" ? "@openai/codex/bin/codex.js" : "@anthropic-ai/claude-code/cli.js",
      );
      if (existsSync(js)) return { command: "node", args: [js] };
    }
  }
}

export function availableAgents() {
  return (Object.keys(agents) as Agent[]).filter((name) => findAgent(name));
}
