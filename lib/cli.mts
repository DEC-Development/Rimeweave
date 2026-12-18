#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve, join } from "node:path";
import { create } from "./create.mts";
import { spawnSync } from "node:child_process";
import { watch } from "chokidar";
import { build } from "./build.mts";
import { previewRuntime,prepareRuntimePreview } from "./preview-runtime.mts";
import { benchmarkQuickJS } from "./benchmark-quickjs.mts";
import { preview } from "./preview.mts";
import { lower } from "./functions.mts";
import { check, config, compile,prepareRules } from "./compiler.mts";

process.setSourceMapsEnabled(true);
function report(error: unknown) {
  console.error(error instanceof Error ? error.stack : String(error));
}
async function dev(root: string, target?: string) {
  let busy = false,
    pending = false;
  let timer: NodeJS.Timeout;
  async function rebuild() {
    if (busy) {
      pending = true;
      return;
    }
    busy = true;
    do {
      pending = false;
      try {
        await build(root, target, false);
      } catch (e) {
        report(e);
      }
    } while (pending);
    busy = false;
  }
  const watcher = watch(
    ["src", "native", "rimeweave.json", "tsconfig.json"].map((p) => join(root, p)),
    { ignoreInitial: true },
  );
  watcher.on("all", () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 90);
  });
  watcher.on("error", report);
  watcher.once("ready", () => {
    console.log("Watching " + root);
    void rebuild();
  });
}
async function main() {
  const {
    positionals: [cmd, arg, ...extra],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      id: { type: "string" },
      rules: { type: "boolean" },
      project: { type: "string", short: "p" },
      help: { type: "boolean", short: "h" },
    },
  });
  const root = resolve(values.project ?? ".");
  if (values.help || !cmd)
    return console.log(
      "rimeweave create <dir> [--id mod_id] | doctor | check | preview [ticks] | profile [ticks] | benchmark [ticks] | build [all|fabric|neoforge|bedrock|netease] | watch [target]\n  -p, --project <directory>",
    );
  if (extra.length) throw Error("Unexpected arguments");
  switch (cmd) {
    case "create":
      if (!arg) throw Error("Missing directory");
      return create(resolve(arg), values.id, values.rules);
    case "prepare-debug": {
      if (!process.env.RIMEWEAVE_DEBUG_SESSION) throw Error("Missing debug session");
      const c=config(root);
      await (c.mode==="runtime"?prepareRuntimePreview(c):prepareRules(c));
      return;
    }
    case "benchmark":
      return benchmarkQuickJS(config(root), Number(arg ?? 100));
    case "preview":
    case "profile":
    case "check": {
      const c = config(root);
      if (cmd === "check") check(root);
      if (c.mode === "runtime") {
        if (cmd === "profile") {
          await previewRuntime(c, Number(arg ?? 10000), true);
          return;
        }
        if (cmd === "preview") {
          await previewRuntime(c, Number(arg ?? 200));
          return;
        }
        console.log("Type checking passed");
        return;
      }
      if (cmd === "profile") throw Error("Profile requires runtime mode");
      const ir = await compile(c);
      for (const java of [true, false]) lower(c.id, ir, java);
      if (cmd === "preview") console.log(preview(ir, Number(arg ?? 200)).join("\n"));
      else console.log("Checked " + ir.rules.length + " rules");
      return;
    }
    case "doctor":
      console.log("node " + process.version);
      for (const [tool, flag] of [
        ["javac", "-version"],
        ["curl", "--version"],
      ]) {
        const result = spawnSync(tool, [flag], { encoding: "utf8" });
        console.log(
          result.status === 0 ? (result.stdout || result.stderr).split("\n")[0] : tool + " missing",
        );
        if (
          result.status !== 0 ||
          (tool === "javac" && !/^javac (?:2[1-9]|[3-9]\d)\b/.test(result.stdout + result.stderr))
        )
          process.exitCode = 1;
      }
      return;
    case "build":
      await build(root, arg);
      return;
    case "watch":
      return dev(root, arg);
    default:
      throw Error("Unknown command: " + cmd);
  }
}
main().catch((e) => {
  report(e);
  process.exitCode = 1;
});
