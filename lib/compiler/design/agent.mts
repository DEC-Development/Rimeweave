import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { frameworkRoot } from "../../project/paths.mts";
import { agentChoice, agents, availableAgents, findAgent } from "../../project/agents.mts";

export const skill = join(frameworkRoot, "skills", "rimeweave-design");
export const schemaPath = join(skill, "response.schema.json");

export async function invokeAgent(prompt: string, choice?: string) {
  const selected = agentChoice(choice);
  const name = selected === "auto" ? availableAgents()[0] : selected;
  const tool = name && findAgent(name);
  if (!tool)
    throw Error(
      name
        ? "找不到 " + agents[name] + "，请检查 PATH 或重新选择 Agent。"
        : "未发现 Codex CLI 或 Claude Code。也可用 design-request 和 generate --stdin 离线导入。",
    );
  console.error("Rimeweave · " + agents[name] + " 正在编译玩法描述…");
  const cwd = mkdtempSync(join(tmpdir(), "rimeweave-agent-"));
  try {
    const args =
      name === "codex"
        ? [
            "exec",
            "--ignore-user-config",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "--output-schema",
            schemaPath,
            "--output-last-message",
            "result.json",
            "-",
          ]
        : [
            "-p",
            "--tools",
            "",
            "--output-format",
            "json",
            "--json-schema",
            readFileSync(schemaPath, "utf8"),
          ];
    const output = await new Promise<string>((resolve, reject) => {
      const child = spawn(tool.command, [...tool.args, ...args], {
        cwd,
        windowsHide: true,
        timeout: 300000,
      });
      let stdout = "",
        stderr = "";
      child.stdout.setEncoding("utf8").on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.setEncoding("utf8").on("data", (chunk) => {
        stderr = (stderr + chunk).slice(-2000);
      });
      child.stdin.on("error", () => {
        /* Process exit reports rejected input. */
      });
      child.once("error", reject);
      child.once("close", (code, signal) => {
        if (code === 0) resolve(stdout);
        else
          reject(
            Error(
              agents[name] + " 失败 (" + (signal ?? code) + ") " + (stderr || stdout).slice(-800),
            ),
          );
      });
      child.stdin.end(prompt);
    });
    if (name === "codex") return readFileSync(join(cwd, "result.json"), "utf8");
    const response = JSON.parse(output);
    if (response.is_error || !response.structured_output)
      throw Error(response.result || "Claude Code 未返回结构化结果。");
    return JSON.stringify(response.structured_output);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
