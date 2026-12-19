import { defineTool } from "@deepseek-ai/dsh-tools";
import { spawn } from "node:child_process";
import { resolveProjectCli } from "../vscode/project-cli.mts";
import { run, description, parameters } from "../agent.mjs";

export const name = "rimeweave";
export const inject = ["tools"];
export function apply(ctx) {
  ctx.tools.register(
    defineTool({
      name: "rimeweave",
      description,
      parameters,
      output: { schema: { type: "string" }, render: (_, value) => [{ type: "text", text: value }] },
      execute: (args) =>
        run(
          args,
          (cwd, argv, input) =>
            new Promise((resolve, reject) => {
              const cli = resolveProjectCli(cwd);
              if (!cli) throw Error("Install @dec-development/rimeweave in the project first.");
              const child = spawn("node", [cli, ...argv], {
                cwd,
                windowsHide: true,
                timeout: 600000,
                env: { ...process.env, RIMEWEAVE_CACHE_ONLY: "1" },
              });
              let out = "",
                err = "";
              child.stdout.setEncoding("utf8").on("data", (s) => (out += s));
              child.stderr.setEncoding("utf8").on("data", (s) => (err += s));
              child.once("error", reject);
              child.once("close", (code) =>
                code === 0 ? resolve(out) : reject(Error(err || out || "Rimeweave terminated")),
              );
              child.stdin.on("error", reject);
              child.stdin.end(input);
            }),
        ),
    }),
  );
}
